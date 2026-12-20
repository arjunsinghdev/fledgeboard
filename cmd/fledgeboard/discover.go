package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/arjunsinghdev/fledgeboard/internal/ats"
	"github.com/arjunsinghdev/fledgeboard/internal/build"
)

// candidate is one line of a candidates file:
//
//	Name
//	Name | slug1, slug2
//	Name | slug1, slug2 | yc small team=12 site=acme.com
//	Name | workable:slug
//
// With no slugs, they are guessed from the name. A slug can name its ATS
// ("workable:acme"); Workable and Recruitee boards must, because those two
// are never asked about a guessed name. The last part marks the company as Y Combinator
// funded and/or a small team, and may give its head count and website: a
// board with far more openings than the company has people, or one whose
// postings never mention Y Combinator or that website (unless the board is
// named like the website and the name is distinctive), belongs to a namesake.
type candidate struct {
	name      string
	slugs     []string
	yc, small bool
	team      int
	site      string
}

func parseCandidates(raw string) []candidate {
	var out []candidate
	seen := map[string]bool{}
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.SplitN(line, "|", 3)
		c := candidate{name: strings.TrimSpace(parts[0])}
		if c.name == "" || seen[strings.ToLower(c.name)] {
			continue
		}
		seen[strings.ToLower(c.name)] = true
		if len(parts) > 1 {
			for _, s := range strings.Split(parts[1], ",") {
				if s = strings.TrimSpace(s); s != "" {
					c.slugs = append(c.slugs, s)
				}
			}
		}
		if len(parts) > 2 {
			for _, f := range strings.Fields(strings.ToLower(parts[2])) {
				switch f {
				case "yc":
					c.yc = true
				case "small":
					c.small = true
				default:
					if v, ok := strings.CutPrefix(f, "site="); ok {
						c.site = v
					}
					if n, err := strconv.Atoi(strings.TrimPrefix(f, "team=")); err == nil && strings.HasPrefix(f, "team=") && n > 0 {
						c.team = n
					}
				}
			}
		}
		if len(c.slugs) == 0 {
			c.slugs = slugVariants(c.name)
		}
		out = append(out, c)
	}
	return out
}

// known reports whether a company already on the list is this candidate: the
// same name, and (when the candidate carries marks, which must not land on a
// namesake) a board that is one of the candidate's slugs.
func known(have build.Company, c candidate) bool {
	if !strings.EqualFold(have.Name, c.name) {
		return false
	}
	if !c.yc && !c.small {
		return true
	}
	for _, s := range c.slugs {
		if _, board, _ := pinned(s); strings.EqualFold(board, have.Board) {
			return true
		}
	}
	return false
}

// mergeCompanies adds the boards just found to the list already kept. Nothing
// already there is dropped or renamed; a board found again only gains marks.
func mergeCompanies(have, found []build.Company) []build.Company {
	out := append([]build.Company(nil), have...)
	at := map[string]int{}
	for i, c := range out {
		at[c.Key()] = i
	}
	for _, c := range found {
		if i, ok := at[c.Key()]; ok {
			out[i].YC = out[i].YC || c.YC
			out[i].Small = out[i].Small || c.Small
			continue
		}
		at[c.Key()] = len(out)
		out = append(out, c)
	}
	sort.SliceStable(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

// discover reads candidates, asks every ATS for each slug and keeps the board
// with the most jobs. With -merge the companies already in -out stay, and
// only candidates not yet there are looked up.
func discover(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("discover", flag.ExitOnError)
	in := fs.String("in", "companies/candidates.txt", "candidate list")
	out := fs.String("out", "companies/companies.json", "where to write the companies found")
	merge := fs.Bool("merge", false, "keep the companies already in -out and add to them")
	workers := fs.Int("workers", 8, "companies probed at once")
	fs.Parse(args)

	raw, err := os.ReadFile(*in)
	if err != nil {
		return err
	}
	cands := parseCandidates(string(raw))

	var have []build.Company
	if *merge {
		b, err := os.ReadFile(*out)
		if err != nil && !os.IsNotExist(err) {
			return err
		}
		if err == nil {
			if err := json.Unmarshal(b, &have); err != nil {
				return fmt.Errorf("%s: %w", *out, err)
			}
		}
	}
	byName := map[string][]int{}
	for i, c := range have {
		byName[strings.ToLower(c.Name)] = append(byName[strings.ToLower(c.Name)], i)
	}
	var todo []candidate
	marked := 0
	for _, c := range cands {
		hit := false
		for _, i := range byName[strings.ToLower(c.name)] {
			if !known(have[i], c) {
				continue
			}
			hit = true
			if (!c.yc || have[i].YC) && (!c.small || have[i].Small) {
				continue // nothing new to say about it
			}
			if c.yc && !ownName(have[i].Board, c.site) {
				// a common name: read the board, and mark it only if its
				// postings show it is the YC company
				check := c
				check.slugs = []string{have[i].ATS + ":" + have[i].Board}
				todo = append(todo, check)
				continue
			}
			marked++
			have[i].YC = have[i].YC || c.yc
			have[i].Small = have[i].Small || c.small
		}
		if !hit {
			todo = append(todo, c)
		}
	}
	if *merge {
		log.Printf("%d companies kept (%d newly marked), %d candidates to look up", len(have), marked, len(todo))
	}

	client := ats.NewClient()
	client.HTTP.Timeout = 40 * time.Second
	var (
		mu    sync.Mutex
		found []build.Company
		wg    sync.WaitGroup
		sem   = make(chan struct{}, *workers)
	)
	for _, c := range todo {
		wg.Add(1)
		go func(c candidate) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			if ctx.Err() != nil {
				return
			}
			best, bestN := build.Company{}, 0
			for _, slug := range c.slugs {
				on, slug, named := pinned(slug)
				if !ats.ValidBoard(slug) {
					continue
				}
				name, jobs, err := client.DetectOn(ctx, on, slug)
				if err != nil && !errors.Is(err, ats.ErrBoardNotFound) {
					log.Printf("%-28s %s: %v", c.name, slug, err)
				}
				// a mark is a claim about the company, so a marked candidate must
				// be named in the postings as written, not just in the board's URL
				if err == nil && (c.yc || c.small) && !namedIn(jobs, c.name) {
					log.Printf("%-28s %s/%s skipped: postings never say %q", c.name, name, slug, c.name)
					continue
				}
				if err == nil && tooManyOpenings(len(jobs), c.team) {
					log.Printf("%-28s %s/%s skipped: %d openings at a company of %d is a namesake's board", c.name, name, slug, len(jobs), c.team)
					continue
				}
				if err == nil && c.yc && !ownName(slug, c.site) && !vouched(jobs, c.site) {
					log.Printf("%-28s %s/%s skipped: a common name, and no posting mentions Y Combinator or %q", c.name, name, slug, c.site)
					continue
				}
				// a guessed name must be borne out by the postings; a board a
				// person named in the file is taken at their word
				if err == nil && !named && !mentions(jobs, c.name) {
					log.Printf("%-28s %s/%s skipped: postings never name the company", c.name, name, slug)
					continue
				}
				if err == nil && len(jobs) > bestN {
					best, bestN = build.Company{Name: c.name, ATS: name, Board: slug, YC: c.yc, Small: c.small}, len(jobs)
				}
			}
			mu.Lock()
			defer mu.Unlock()
			if bestN > 0 {
				found = append(found, best)
				log.Printf("%-28s %-10s %-24s %d jobs", c.name, best.ATS, best.Board, bestN)
			} else {
				log.Printf("%-28s not found", c.name)
			}
		}(c)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return ctx.Err() // a half-finished run must not overwrite the list
	}
	sort.Slice(found, func(i, j int) bool { return strings.ToLower(found[i].Name) < strings.ToLower(found[j].Name) })
	all := mergeCompanies(have, found)
	b, _ := json.MarshalIndent(all, "", "  ")
	log.Printf("found %d of %d candidates; %d companies in %s", len(found), len(todo), len(all), *out)
	return os.WriteFile(*out, append(b, '\n'), 0o644)
}

// pinned splits "workable:acme" into the one provider to ask and the board,
// and says the ATS was named; a plain slug is asked of every provider that
// may be probed.
func pinned(slug string) (on []string, board string, named bool) {
	if name, board, ok := strings.Cut(slug, ":"); ok {
		for _, s := range ats.Supported {
			if strings.EqualFold(s, name) {
				return []string{s}, board, true
			}
		}
	}
	return ats.Probed, slug, false
}

// mentions reports whether a board's postings name the company, so a
// generic slug ("remote", "block") is not credited to the wrong company.
func mentions(jobs []ats.Job, name string) bool {
	needle := nameCore(name)
	hits, n := 0, 0
	for _, j := range jobs {
		if n == 40 {
			break
		}
		n++
		if strings.Contains(strings.ToLower(j.Description+" "+j.URL), needle) {
			hits++
		}
	}
	return n > 0 && hits*100 >= n*30
}

// DistinctName is the length from which a board name that is also the
// company's website name is taken to be the company's own. Shorter ones
// ("extend", "pulse", "flex") are words several companies share.
const DistinctName = 7

// ownName reports whether a board is named like the company's website
// ("assemblyai" and assemblyai.com) and the name is long enough to be its own.
func ownName(board, site string) bool {
	squash := func(s string) string {
		return strings.Map(func(r rune) rune {
			if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, strings.ToLower(s))
	}
	b := squash(board)
	return len(b) >= DistinctName && b == squash(siteLabel("https://"+site))
}

// vouched reports whether a board's postings tie it to the YC company and not
// a namesake: one of them mentions Y Combinator, or the company's own website.
func vouched(jobs []ats.Job, site string) bool {
	for _, j := range jobs {
		if wholeWord(j.Description, "Y Combinator") || wholeWord(j.Description, "YC") || wholeWord(j.Description, "YCombinator") {
			return true
		}
		if site != "" && wholeWord(strings.ToLower(j.Description+" "+j.URL), site) {
			return true
		}
	}
	return false
}

// tooManyOpenings reports a board that cannot be this company's: twice as
// many open roles as it has people. The head count is often a year stale, so
// the rule leaves room for a team that has grown since.
func tooManyOpenings(jobs, team int) bool { return team > 0 && jobs > max(20, 2*team) }

// nameCore is a company's name, lower-cased, without the endings postings
// leave out ("Acme Labs" is "acme").
func nameCore(name string) string {
	needle := strings.ToLower(name)
	for _, suffix := range []string{" inc", " labs", " ai", ".ai", " technologies", " health", " systems", ".io", ".com", " security", " financial"} {
		if n := strings.TrimSuffix(needle, suffix); len(n) >= 3 {
			needle = n
		}
	}
	return needle
}

// namedIn is the stricter check: the name, capitalised as the company writes
// it and as a whole word, in the text of a third of the postings. A board
// called "arc" that belongs to another company fails it.
func namedIn(jobs []ats.Job, name string) bool {
	hits, n := 0, 0
	for _, j := range jobs {
		if n == 40 {
			break
		}
		n++
		if wholeWord(j.Description, name) {
			hits++
		}
	}
	return n > 0 && hits*100 >= n*30
}

func wholeWord(text, word string) bool {
	edge := func(r byte) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9')
	}
	for from := 0; ; {
		i := strings.Index(text[from:], word)
		if i < 0 {
			return false
		}
		i += from
		end := i + len(word)
		if (i == 0 || edge(text[i-1])) && (end == len(text) || edge(text[end])) {
			return true
		}
		from = i + 1
	}
}

func slugVariants(name string) []string {
	n := strings.ToLower(name)
	n = strings.NewReplacer(".", "", "'", "", "&", "and", ",", "").Replace(n)
	words := strings.Fields(n)
	joined := strings.Join(words, "")
	out := []string{joined}
	if len(words) > 1 {
		out = append(out, strings.Join(words, "-"))
	}
	return out
}

// ycCompany is one entry of the community-kept list of Y Combinator
// companies (github.com/yc-oss/api), built from YC's public directory.
type ycCompany struct {
	Name       string `json:"name"`
	Slug       string `json:"slug"`
	Website    string `json:"website"`
	Status     string `json:"status"`
	IsHiring   bool   `json:"isHiring"`
	TopCompany bool   `json:"top_company"`
	TeamSize   int    `json:"team_size"`
}

// SmallTeam is the head count up to which a YC company counts as a small team.
const SmallTeam = 50

// LikelyHiring is the head count from which a YC company is looked up even
// when YC's directory does not mark it as hiring: at that size most have a
// job board, and only a board with open roles on it gets the company listed.
const LikelyHiring = 25

// ycCandidates turns the YC list into candidate lines: companies still
// running that YC marks as hiring, its top companies, and the larger ones.
func ycCandidates(list []ycCompany) []string {
	var lines []string
	seen := map[string]bool{}
	for _, c := range list {
		name := strings.Join(strings.Fields(strings.NewReplacer("|", " ", "#", " ").Replace(c.Name)), " ")
		if name == "" || seen[strings.ToLower(name)] {
			continue
		}
		if c.Status != "Active" && c.Status != "Public" {
			continue
		}
		if !c.IsHiring && !c.TopCompany && c.TeamSize < LikelyHiring {
			continue
		}
		seen[strings.ToLower(name)] = true
		var slugs []string
		add := func(s string) {
			s = strings.ToLower(strings.TrimSpace(s))
			if !ats.ValidBoard(s) || len(s) < 2 {
				return
			}
			for _, o := range slugs {
				if o == s {
					return
				}
			}
			slugs = append(slugs, s)
		}
		for _, s := range slugVariants(name) {
			add(s)
		}
		add(c.Slug)
		add(siteLabel(c.Website))
		if len(slugs) == 0 {
			continue
		}
		marks := "yc"
		if c.TeamSize > 0 && c.TeamSize <= SmallTeam {
			marks += " small"
		}
		if c.TeamSize > 0 {
			marks += " team=" + strconv.Itoa(c.TeamSize)
		}
		if h := siteHost(c.Website); h != "" {
			marks += " site=" + h
		}
		lines = append(lines, name+" | "+strings.Join(slugs, ", ")+" | "+marks)
	}
	sort.Slice(lines, func(i, j int) bool { return strings.ToLower(lines[i]) < strings.ToLower(lines[j]) })
	return lines
}

// siteHost is a website's host without "www.": "https://www.acme.com/x" -> "acme.com".
func siteHost(site string) string {
	u, err := url.Parse(strings.TrimSpace(site))
	if err != nil || !strings.Contains(u.Hostname(), ".") || strings.ContainsAny(u.Hostname(), " |#") {
		return ""
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
}

// siteLabel is the name part of a website: "https://www.circuithub.com/x" -> "circuithub".
func siteLabel(site string) string {
	u, err := url.Parse(strings.TrimSpace(site))
	if err != nil || u.Hostname() == "" {
		return ""
	}
	parts := strings.Split(strings.TrimPrefix(strings.ToLower(u.Hostname()), "www."), ".")
	if len(parts) < 2 {
		return ""
	}
	// "acme.co.uk" and "acme.com.au" keep "acme"
	if n := len(parts); n >= 3 && len(parts[n-1]) == 2 && (parts[n-2] == "co" || parts[n-2] == "com") {
		return parts[n-3]
	}
	return parts[len(parts)-2]
}

// ycList writes the candidates file for Y Combinator startups.
func ycList(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("yc", flag.ExitOnError)
	src := fs.String("src", "https://yc-oss.github.io/api/companies/all.json", "the YC company list (a URL or a file)")
	out := fs.String("out", "companies/yc.txt", "where to write the candidates")
	fs.Parse(args)

	var raw []byte
	var err error
	if strings.HasPrefix(*src, "https://") {
		req, e := http.NewRequestWithContext(ctx, http.MethodGet, *src, nil)
		if e != nil {
			return e
		}
		req.Header.Set("User-Agent", ats.NewClient().UserAgent)
		resp, e := (&http.Client{Timeout: 2 * time.Minute}).Do(req)
		if e != nil {
			return e
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fmt.Errorf("GET %s: %s", *src, resp.Status)
		}
		raw, err = io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	} else {
		raw, err = os.ReadFile(*src)
	}
	if err != nil {
		return err
	}
	var list []ycCompany
	if err := json.Unmarshal(raw, &list); err != nil {
		return fmt.Errorf("YC list: %w", err)
	}
	lines := ycCandidates(list)
	if len(lines) < 100 {
		return fmt.Errorf("only %d of %d YC companies qualify: the list looks wrong, keeping %s", len(lines), len(list), *out)
	}
	head := "# Y Combinator startups that are likely hiring, from YC's public directory\n" +
		"# (github.com/yc-oss/api). Written by `fledgeboard yc`; do not edit by hand.\n" +
		"# Name | board slugs to try | marks. `fledgeboard discover -in companies/yc.txt -merge` adds them.\n"
	log.Printf("%d of %d YC companies are running and likely hiring", len(lines), len(list))
	return os.WriteFile(*out, []byte(head+strings.Join(lines, "\n")+"\n"), 0o644)
}
