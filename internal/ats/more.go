package ats

// Providers added for companies outside the big US job-board systems: Keka
// and Kula (India), Teamtailor (the Nordics and Europe), Gem, Recruiterbox
// (Trakstar Hire), Breezy, Rippling and BambooHR.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// errLayout marks a page or feed that no longer looks the way its reader
// expects. It is an error, never "no jobs": the board then keeps the jobs it
// had, instead of losing them all to a redesign.
var errLayout = errors.New("the page is not laid out as expected")

// hostBoard reports whether a board can be part of a host name.
func hostBoard(board string) bool { return board != "" && !strings.ContainsAny(board, "._") }

// ---------- JSON-LD ----------

// posting is the schema.org JobPosting a careers page embeds for search engines.
type posting struct {
	Type        any    `json:"@type"`
	Title       string `json:"title"`
	Description string `json:"description"`
	DatePosted  string `json:"datePosted"`
	Employment  any    `json:"employmentType"` // a string or a list of them
	LocType     any    `json:"jobLocationType"`
	Location    any    `json:"jobLocation"` // a Place or a list of them
	Salary      *struct {
		Currency string `json:"currency"`
		Value    any    `json:"value"` // a number, or {minValue, maxValue, unitText}
	} `json:"baseSalary"`
}

var reLD = regexp.MustCompile(`(?is)<script[^>]*type=["']application/ld\+json["'][^>]*>(.*?)</script>`)

// jobPosting finds the JobPosting in a page's JSON-LD.
func jobPosting(page string) (*posting, bool) {
	for _, m := range reLD.FindAllStringSubmatch(page, -1) {
		var one posting
		if json.Unmarshal([]byte(m[1]), &one) == nil && isType(one.Type, "JobPosting") {
			return &one, true
		}
		var many []posting
		if json.Unmarshal([]byte(m[1]), &many) == nil {
			for i := range many {
				if isType(many[i].Type, "JobPosting") {
					return &many[i], true
				}
			}
		}
	}
	return nil, false
}

func isType(v any, want string) bool {
	switch t := v.(type) {
	case string:
		return t == want
	case []any:
		for _, x := range t {
			if x == want {
				return true
			}
		}
	}
	return false
}

func (p *posting) employment() string {
	switch t := p.Employment.(type) {
	case string:
		return t
	case []any:
		var out []string
		for _, x := range t {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
		return strings.Join(out, ", ")
	}
	return ""
}

func (p *posting) remote() bool { return strings.Contains(fmt.Sprint(p.LocType), "TELECOMMUTE") }

// locations reads jobLocation: a Place, or a list of them, each with an address.
func (p *posting) locations() []string {
	var out []string
	var one func(v any)
	one = func(v any) {
		switch t := v.(type) {
		case []any:
			for _, x := range t {
				one(x)
			}
		case map[string]any:
			a, _ := t["address"].(map[string]any)
			if a == nil {
				return
			}
			str := func(k string) string {
				if c, ok := a[k].(map[string]any); ok { // addressCountry may be {"name": "India"}
					s, _ := c["name"].(string)
					return s
				}
				s, _ := a[k].(string)
				return s
			}
			out = append(out, place(str("addressLocality"), str("addressRegion"), str("addressCountry")))
		}
	}
	one(p.Location)
	return dedupe(out)
}

func (p *posting) salary() *Salary {
	if p.Salary == nil || p.Salary.Currency == "" {
		return nil
	}
	v, _ := p.Salary.Value.(map[string]any)
	if v == nil {
		return nil
	}
	lo, hi := number(v["minValue"]), number(v["maxValue"])
	if hi == 0 {
		hi = number(v["value"])
	}
	unit, _ := v["unitText"].(string)
	if hi <= 0 || unit == "" {
		return nil // without the period a number says nothing
	}
	return &Salary{Min: lo, Max: max(lo, hi), Currency: strings.ToUpper(p.Salary.Currency), Interval: strings.ToLower(unit)}
}

// ---------- Keka ----------

type keka struct{ c *Client }

func (keka) Name() string { return "keka" }

var reKekaPortal = regexp.MustCompile(`/ats/documents/([0-9a-fA-F-]{36})/careerportal`)

// Fetch reads the careers page for the company's portal id, then the feed
// the page itself loads its openings from.
func (k keka) Fetch(ctx context.Context, board string) ([]Job, error) {
	if !hostBoard(board) {
		return nil, ErrBoardNotFound
	}
	base := strings.ReplaceAll(k.c.Keka, "{board}", pathEscape(board))
	page, err := k.c.getText(ctx, base+"/careers")
	if err != nil {
		return nil, err
	}
	m := reKekaPortal.FindStringSubmatch(page)
	if m == nil {
		if strings.Contains(page, "Invalid Tenant") {
			return nil, ErrBoardNotFound
		}
		return nil, fmt.Errorf("keka %s: no portal id on the careers page: %w", board, errLayout)
	}
	var out []struct {
		ID         any    `json:"id"`
		Title      string `json:"title"`
		Text       string `json:"description"`
		Department string `json:"departmentName"`
		Experience string `json:"experience"`
		Published  string `json:"publishedOn"`
		Pay        string `json:"salaryRangeFormat"`
		Skills     []any  `json:"skillNames"`
		Locations  []struct {
			Name    string `json:"name"`
			City    string `json:"city"`
			State   string `json:"state"`
			Country string `json:"countryName"`
		} `json:"jobLocations"`
	}
	if err := k.c.getJSON(ctx, base+"/careers/api/embedjobs/default/active/"+m[1], &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out))
	for _, j := range out {
		id := strings.TrimSuffix(fmt.Sprint(j.ID), ".0")
		if j.ID == nil || id == "" || id == "0" {
			continue
		}
		if f, ok := j.ID.(float64); ok {
			id = fmt.Sprintf("%.0f", f)
		}
		var locs []string
		for _, l := range j.Locations {
			if loc := place(l.City, l.State, l.Country); loc != "" {
				locs = append(locs, loc)
			} else {
				locs = append(locs, l.Name)
			}
		}
		// what the board says outside the text, where the text's readers find it
		text := HTMLToText(j.Text)
		if e := strings.TrimSpace(j.Experience); e != "" {
			text = "Experience: " + strings.NewReplacer("–", "-", "—", "-").Replace(e) + "\n" + text
		}
		if p := strings.TrimSpace(j.Pay); p != "" {
			text += "\nSalary: " + p
		}
		var skills []string
		for _, s := range j.Skills {
			if str, ok := s.(string); ok {
				skills = append(skills, str)
			}
		}
		if len(skills) > 0 {
			text += "\nSkills: " + strings.Join(skills, ", ")
		}
		jobs = append(jobs, Job{
			ID: id, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(j.Department),
			Locations: dedupe(locs), URL: "https://" + pathEscape(board) + ".keka.com/careers/jobdetails/" + pathEscape(id),
			Description: strings.TrimSpace(text), PostedAt: parseTime(j.Published),
		})
	}
	if len(out) > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("keka %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- Kula ----------

type kula struct{ c *Client }

func (kula) Name() string { return "kula" }

func (k kula) Fetch(ctx context.Context, board string) ([]Job, error) {
	return k.FetchNew(ctx, board, nil)
}

var (
	reKulaText = regexp.MustCompile(`(?s)<p[^>]*>(.*?)</p>`)
	reComment  = regexp.MustCompile(`(?s)<!--.*?-->`)
	// the page inlines its styles next to the text (<style>.css-1o8b4hp{...}</style>)
	reStyle = regexp.MustCompile(`(?is)<(style|script)\b[^>]*>.*?</(style|script)>`)
)

// FetchNew reads the careers page, which Kula renders on the server: every
// opening is a card that ends in a link to /{board}/{id}-{title}. The card
// gives the title and place; the posting's own page carries the rest as a
// schema.org JobPosting, read once per job. Kula has no feed, and its
// robots.txt allows these pages (it disallows /api/, which is not used).
func (k kula) FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error) {
	base := k.c.Kula + "/" + pathEscape(board)
	page, err := k.c.getText(ctx, base)
	if err != nil {
		return nil, err
	}
	page = reStyle.ReplaceAllString(page, "")
	reLink := regexp.MustCompile(`href="/` + regexp.QuoteMeta(pathEscape(board)) + `/(\d+)(-[A-Za-z0-9-]*)?"`)
	links := reLink.FindAllStringSubmatchIndex(page, -1)
	if len(links) == 0 {
		// a redesign must not read as "no openings"
		if strings.Contains(page, "Apply Now") || strings.Contains(page, `"JobPosting"`) || !strings.Contains(strings.ToLower(page), "kula") {
			return nil, fmt.Errorf("kula %s: no posting links: %w", board, errLayout)
		}
		return []Job{}, nil
	}
	var jobs []Job
	var paths []string
	seen := map[string]bool{}
	from := 0
	for _, l := range links {
		id, path := page[l[2]:l[3]], page[l[0]+len(`href="`):l[1]-1]
		card := page[from:l[0]]
		from = l[1]
		if seen[id] {
			continue
		}
		seen[id] = true
		var texts []string
		for _, m := range reKulaText.FindAllStringSubmatch(card, -1) {
			if t := strings.TrimSpace(HTMLToText(reComment.ReplaceAllString(m[1], ""))); t != "" {
				texts = append(texts, t)
			}
		}
		// a card reads: title, place, "Full time • On-Site"
		if len(texts) == 0 {
			return nil, fmt.Errorf("kula %s: posting %s has no title: %w", board, id, errLayout)
		}
		if len(texts) > 3 {
			texts = texts[len(texts)-3:] // the first card follows the page's own text
		}
		job := Job{ID: id, Title: texts[0], URL: k.c.Kula + path, NoDetail: true}
		if len(texts) == 3 {
			job.Locations = dedupe([]string{texts[1]})
		}
		if kind := texts[len(texts)-1]; len(texts) > 1 {
			job.Employment = kind
			job.Remote = strings.Contains(strings.ToLower(kind), "remote")
		}
		jobs = append(jobs, job)
		paths = append(paths, path)
	}
	err = k.c.readDetails(ctx, "kula", jobs, known, 2, func(i int) error {
		page, err := k.c.getText(ctx, k.c.Kula+paths[i])
		if err != nil {
			return err
		}
		p, ok := jobPosting(page)
		if !ok {
			return errLayout
		}
		if t := strings.TrimSpace(p.Title); t != "" {
			jobs[i].Title = t
		}
		if locs := p.locations(); len(locs) > 0 {
			jobs[i].Locations = locs
		}
		jobs[i].Description, jobs[i].PostedAt, jobs[i].Salary = HTMLToText(p.Description), parseTime(p.DatePosted), p.salary()
		jobs[i].Remote = jobs[i].Remote || p.remote()
		return nil
	})
	if err != nil {
		return nil, err
	}
	return jobs, nil
}

// ---------- Teamtailor ----------

type teamtailor struct{ c *Client }

func (teamtailor) Name() string { return "teamtailor" }

// ttPage is the fewest jobs a full page of the feed could hold: a shorter
// answer is the whole board, and costs no second request.
const ttPage = 50

// Fetch reads the RSS feed every Teamtailor career site publishes. The feed
// takes ?offset=N; it is asked for more only after a long page.
func (t teamtailor) Fetch(ctx context.Context, board string) ([]Job, error) {
	if !hostBoard(board) {
		return nil, ErrBoardNotFound
	}
	base := strings.ReplaceAll(t.c.Teamtailor, "{board}", pathEscape(board))
	var jobs []Job
	seen, raw := map[string]bool{}, 0
	for offset := 0; offset < 20000; {
		var out struct {
			Channel *struct {
				Items []struct {
					Title      string `xml:"title"`
					Text       string `xml:"description"`
					Published  string `xml:"pubDate"`
					Link       string `xml:"link"`
					Remote     string `xml:"remoteStatus"`
					GUID       string `xml:"guid"`
					Department string `xml:"department"`
					Locations  []struct {
						Name    string `xml:"name"`
						City    string `xml:"city"`
						Country string `xml:"country"`
					} `xml:"locations>location"`
				} `xml:"item"`
			} `xml:"channel"`
		}
		url := base + "/jobs.rss"
		if offset > 0 {
			url += fmt.Sprintf("?offset=%d", offset)
		}
		if err := t.c.getXML(ctx, url, &out); err != nil {
			return nil, err
		}
		if out.Channel == nil {
			return nil, fmt.Errorf("teamtailor %s: not a feed: %w", board, errLayout)
		}
		added := 0
		raw += len(out.Channel.Items)
		for _, j := range out.Channel.Items {
			id := strings.TrimSpace(j.GUID)
			if id == "" || seen[id] {
				continue
			}
			seen[id] = true
			added++
			var locs []string
			for _, l := range j.Locations {
				if loc := place(l.City, l.Country); loc != "" {
					locs = append(locs, loc)
				} else {
					locs = append(locs, l.Name)
				}
			}
			jobs = append(jobs, Job{
				ID: id, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(j.Department),
				Locations: dedupe(locs), Remote: strings.EqualFold(strings.TrimSpace(j.Remote), "fully"),
				URL: strings.TrimSpace(j.Link), Description: HTMLToText(j.Text), PostedAt: parseTime(strings.TrimSpace(j.Published)),
			})
		}
		// a feed that ignores the offset answers with the same items again
		if added == 0 || len(out.Channel.Items) < ttPage {
			break
		}
		offset += len(out.Channel.Items)
	}
	if raw > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("teamtailor %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- Gem ----------

type gem struct{ c *Client }

func (gem) Name() string { return "gem" }

func (g gem) Fetch(ctx context.Context, board string) ([]Job, error) {
	type named struct {
		Name string `json:"name"`
	}
	var out []struct {
		ID         string  `json:"id"`
		Title      string  `json:"title"`
		Content    string  `json:"content"`
		Plain      string  `json:"content_plain"`
		URL        string  `json:"absolute_url"`
		Published  string  `json:"first_published_at"`
		Employment string  `json:"employment_type"`
		LocType    string  `json:"location_type"`
		Location   named   `json:"location"`
		Offices    []named `json:"offices"`
		Depts      []named `json:"departments"`
	}
	if err := g.c.getJSON(ctx, g.c.Gem+"/job_board/v0/"+pathEscape(board)+"/job_posts/", &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out))
	for _, j := range out {
		if j.ID == "" {
			continue
		}
		locs := []string{j.Location.Name}
		for _, o := range j.Offices {
			locs = append(locs, o.Name)
		}
		text := HTMLToText(j.Content)
		if text == "" {
			text = strings.TrimSpace(j.Plain)
		}
		dept := ""
		if len(j.Depts) > 0 {
			dept = j.Depts[0].Name
		}
		jobs = append(jobs, Job{
			ID: j.ID, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(dept), Locations: dedupe(locs),
			Remote: strings.EqualFold(j.LocType, "remote"), Employment: j.Employment, URL: j.URL,
			Description: text, PostedAt: parseTime(j.Published),
		})
	}
	if len(out) > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("gem %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- Recruiterbox (Trakstar Hire) ----------

type recruiterbox struct{ c *Client }

func (recruiterbox) Name() string { return "recruiterbox" }

func (r recruiterbox) Fetch(ctx context.Context, board string) ([]Job, error) {
	const size = 100
	var jobs []Job
	seen, raw := map[string]bool{}, 0
	for offset := 0; offset < 100*size; offset += size {
		var out struct {
			Meta struct {
				Total int `json:"total"`
			} `json:"meta"`
			Objects []struct {
				ID       string `json:"id"`
				Title    string `json:"title"`
				Text     string `json:"description"`
				URL      string `json:"hosted_url"`
				Remote   bool   `json:"allows_remote"`
				Type     string `json:"position_type"`
				Team     string `json:"team"`
				Location struct {
					City    string `json:"city"`
					State   string `json:"state"`
					Country string `json:"country"`
				} `json:"location"`
			} `json:"objects"`
		}
		url := fmt.Sprintf("%s/v1/openings?client_name=%s&limit=%d&offset=%d", r.c.Recruiterbox, pathEscape(board), size, offset)
		if err := r.c.getJSON(ctx, url, &out); err != nil {
			if strings.Contains(err.Error(), "Invalid client name") {
				return nil, ErrBoardNotFound
			}
			return nil, err
		}
		raw += len(out.Objects)
		added := 0
		for _, j := range out.Objects {
			if j.ID == "" || seen[j.ID] {
				continue
			}
			seen[j.ID] = true
			added++
			jobs = append(jobs, Job{
				ID: j.ID, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(j.Team),
				Locations: dedupe([]string{place(j.Location.City, j.Location.State, j.Location.Country)}),
				Remote:    j.Remote, Employment: j.Type, URL: j.URL, Description: HTMLToText(j.Text),
			})
		}
		// an API that ignores the offset answers with the same openings again
		if added == 0 || offset+size >= out.Meta.Total {
			break
		}
	}
	if raw > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("recruiterbox %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- Breezy ----------

type breezy struct{ c *Client }

func (breezy) Name() string { return "breezy" }

func (b breezy) Fetch(ctx context.Context, board string) ([]Job, error) {
	return b.FetchNew(ctx, board, nil)
}

// FetchNew reads the board's JSON list, then each new posting's page for its
// text (a schema.org JobPosting).
func (b breezy) FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error) {
	if !hostBoard(board) {
		return nil, ErrBoardNotFound
	}
	type loc struct {
		Name    string `json:"name"`
		City    string `json:"city"`
		Remote  bool   `json:"is_remote"`
		Country struct {
			Name string `json:"name"`
		} `json:"country"`
	}
	var out []struct {
		ID        string `json:"id"`
		Friendly  string `json:"friendly_id"`
		Name      string `json:"name"`
		Published string `json:"published_date"`
		Dept      string `json:"department"`
		Salary    string `json:"salary"`
		Type      struct {
			Name string `json:"name"`
		} `json:"type"`
		Location  loc   `json:"location"`
		Locations []loc `json:"locations"`
	}
	base := strings.ReplaceAll(b.c.Breezy, "{board}", pathEscape(board))
	if err := b.c.getJSON(ctx, base+"/json", &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out))
	var paths, pay []string
	for _, j := range out {
		if j.ID == "" || j.Friendly == "" {
			continue
		}
		remote := j.Location.Remote
		var locs []string
		for _, l := range append([]loc{j.Location}, j.Locations...) {
			if p := place(l.City, l.Country.Name); p != "" {
				locs = append(locs, p)
			} else {
				locs = append(locs, l.Name)
			}
		}
		path := "/p/" + pathEscape(j.Friendly)
		jobs = append(jobs, Job{
			ID: j.ID, Title: strings.TrimSpace(j.Name), Department: CleanDepartment(j.Dept), Locations: dedupe(locs),
			Remote: remote, Employment: j.Type.Name, URL: "https://" + pathEscape(board) + ".breezy.hr" + path,
			PostedAt: parseTime(j.Published), NoDetail: true,
		})
		paths = append(paths, path)
		pay = append(pay, strings.TrimSpace(j.Salary))
	}
	err := b.c.readDetails(ctx, "breezy", jobs, known, 2, func(i int) error {
		page, err := b.c.getText(ctx, base+paths[i])
		if err != nil {
			return err
		}
		p, ok := jobPosting(page)
		if !ok {
			return errLayout
		}
		text := HTMLToText(p.Description)
		if pay[i] != "" {
			text += "\nSalary: " + pay[i]
		}
		jobs[i].Description, jobs[i].Salary = text, p.salary()
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(out) > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("breezy %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- Rippling ----------

type rippling struct{ c *Client }

func (rippling) Name() string { return "rippling" }

func (r rippling) Fetch(ctx context.Context, board string) ([]Job, error) {
	return r.FetchNew(ctx, board, nil)
}

func (r rippling) FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error) {
	type label struct {
		Label string `json:"label"`
	}
	var out []struct {
		UUID     string `json:"uuid"`
		Name     string `json:"name"`
		URL      string `json:"url"`
		Dept     label  `json:"department"`
		Location label  `json:"workLocation"`
	}
	base := r.c.Rippling + "/platform/api/ats/v1/board/" + pathEscape(board) + "/jobs"
	if err := r.c.getJSON(ctx, base, &out); err != nil {
		return nil, err
	}
	// a job open in three places is listed three times
	var jobs []Job
	at := map[string]int{}
	for _, j := range out {
		if j.UUID == "" {
			continue
		}
		if i, ok := at[j.UUID]; ok {
			jobs[i].Locations = dedupe(append(jobs[i].Locations, j.Location.Label))
			continue
		}
		at[j.UUID] = len(jobs)
		jobs = append(jobs, Job{
			ID: j.UUID, Title: strings.TrimSpace(j.Name), Department: CleanDepartment(j.Dept.Label),
			Locations: dedupe([]string{j.Location.Label}), URL: j.URL, NoDetail: true,
		})
	}
	for i := range jobs {
		jobs[i].Remote = strings.Contains(strings.ToLower(strings.Join(jobs[i].Locations, " ")), "remote")
	}
	err := r.c.readDetails(ctx, "rippling", jobs, known, 2, func(i int) error {
		var d struct {
			Description struct {
				Company string `json:"company"`
				Role    string `json:"role"`
			} `json:"description"`
			Created    string `json:"createdOn"`
			Employment label  `json:"employmentType"`
		}
		if err := r.c.getJSON(ctx, base+"/"+pathEscape(jobs[i].ID), &d); err != nil {
			return err
		}
		jobs[i].Description = strings.TrimSpace(HTMLToText(d.Description.Role) + "\n" + HTMLToText(d.Description.Company))
		jobs[i].PostedAt, jobs[i].Employment = parseTime(d.Created), d.Employment.Label
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(out) > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("rippling %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}

// ---------- BambooHR ----------

type bambooHR struct{ c *Client }

func (bambooHR) Name() string { return "bamboohr" }

func (b bambooHR) Fetch(ctx context.Context, board string) ([]Job, error) {
	return b.FetchNew(ctx, board, nil)
}

func (b bambooHR) FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error) {
	if !hostBoard(board) {
		return nil, ErrBoardNotFound
	}
	type loc struct {
		City    string `json:"city"`
		State   string `json:"state"`
		Country string `json:"addressCountry"`
	}
	var out struct {
		Result []struct {
			ID         string `json:"id"`
			Name       string `json:"jobOpeningName"`
			Dept       string `json:"departmentLabel"`
			Employment string `json:"employmentStatusLabel"`
			Location   loc    `json:"location"`
			Remote     any    `json:"isRemote"`
			LocType    string `json:"locationType"` // "1" is remote, "2" hybrid
		} `json:"result"`
	}
	base := strings.ReplaceAll(b.c.BambooHR, "{board}", pathEscape(board))
	if err := b.c.getJSON(ctx, base+"/careers/list", &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Result))
	for _, j := range out.Result {
		if j.ID == "" {
			continue
		}
		remote, _ := j.Remote.(bool)
		jobs = append(jobs, Job{
			ID: j.ID, Title: strings.TrimSpace(j.Name), Department: CleanDepartment(j.Dept),
			Locations: dedupe([]string{place(j.Location.City, j.Location.State)}), Remote: remote || j.LocType == "1",
			Employment: j.Employment, URL: "https://" + pathEscape(board) + ".bamboohr.com/careers/" + pathEscape(j.ID), NoDetail: true,
		})
	}
	err := b.c.readDetails(ctx, "bamboohr", jobs, known, 2, func(i int) error {
		var d struct {
			Result struct {
				Job struct {
					Text     string `json:"description"`
					Pay      string `json:"compensation"`
					Posted   string `json:"datePosted"`
					Location loc    `json:"location"`
				} `json:"jobOpening"`
			} `json:"result"`
		}
		if err := b.c.getJSON(ctx, base+"/careers/"+pathEscape(jobs[i].ID)+"/detail", &d); err != nil {
			return err
		}
		j := d.Result.Job
		text := HTMLToText(j.Text)
		if p := strings.TrimSpace(j.Pay); p != "" {
			text += "\nSalary: " + p
		}
		if l := place(j.Location.City, j.Location.State, j.Location.Country); l != "" {
			jobs[i].Locations = []string{l}
		}
		jobs[i].Description, jobs[i].PostedAt = text, parseTime(j.Posted)
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(out.Result) > 0 && len(jobs) == 0 {
		// every item lost its id: a renamed field, not an empty board
		return nil, fmt.Errorf("bamboohr %s: items without ids: %w", board, errLayout)
	}
	return jobs, nil
}
