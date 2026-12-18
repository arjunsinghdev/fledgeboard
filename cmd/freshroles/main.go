// Command freshroles reads the public job boards of every tracked company
// and writes the static site's data. Run daily by GitHub Actions.
//
//	freshroles discover   find which ATS hosts each candidate company
//	freshroles crawl      read every board and write site/data and site/feeds
//	freshroles serve      serve the site locally
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/arjunsingh-glitch/freshroles/internal/ats"
	"github.com/arjunsingh-glitch/freshroles/internal/build"
)

func main() {
	log.SetFlags(0)
	if len(os.Args) < 2 {
		usage()
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	var err error
	switch os.Args[1] {
	case "discover":
		err = discover(ctx, os.Args[2:])
	case "crawl":
		err = crawl(ctx, os.Args[2:])
	case "serve":
		err = serve(os.Args[2:])
	default:
		usage()
	}
	if err != nil {
		log.Fatal("freshroles: ", err)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: freshroles discover|crawl|serve [flags]  (-h for flags)")
	os.Exit(2)
}

// discover reads candidates ("Name" or "Name | slug1, slug2" per line), asks
// every ATS for each slug and keeps the board with the most jobs.
func discover(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("discover", flag.ExitOnError)
	in := fs.String("in", "companies/candidates.txt", "candidate list")
	out := fs.String("out", "companies/companies.json", "where to write the companies found")
	workers := fs.Int("workers", 10, "companies probed at once")
	fs.Parse(args)

	raw, err := os.ReadFile(*in)
	if err != nil {
		return err
	}
	type cand struct {
		name  string
		slugs []string
	}
	var cands []cand
	seenName := map[string]bool{}
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		name, slugList, _ := strings.Cut(line, "|")
		name = strings.TrimSpace(name)
		if seenName[strings.ToLower(name)] {
			continue
		}
		seenName[strings.ToLower(name)] = true
		var slugs []string
		for _, s := range strings.Split(slugList, ",") {
			if s = strings.TrimSpace(s); s != "" {
				slugs = append(slugs, s)
			}
		}
		if len(slugs) == 0 {
			slugs = slugVariants(name)
		}
		cands = append(cands, cand{name, slugs})
	}

	client := ats.NewClient()
	client.HTTP.Timeout = 40 * time.Second
	var (
		mu    sync.Mutex
		found []build.Company
		wg    sync.WaitGroup
		sem   = make(chan struct{}, *workers)
	)
	for _, c := range cands {
		wg.Add(1)
		go func(c cand) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			best, bestN := build.Company{}, 0
			for _, slug := range c.slugs {
				if !ats.ValidBoard(slug) {
					continue
				}
				name, jobs, err := client.Detect(ctx, slug)
				if err == nil && !mentions(jobs, c.name) {
					log.Printf("%-28s %s/%s skipped: postings never name the company", c.name, name, slug)
					continue
				}
				if err == nil && len(jobs) > bestN {
					best, bestN = build.Company{Name: c.name, ATS: name, Board: slug}, len(jobs)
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
	sort.Slice(found, func(i, j int) bool { return strings.ToLower(found[i].Name) < strings.ToLower(found[j].Name) })
	// one board must not appear twice under two names
	var uniq []build.Company
	seen := map[string]bool{}
	for _, c := range found {
		if !seen[c.Key()] {
			seen[c.Key()] = true
			uniq = append(uniq, c)
		}
	}
	b, _ := json.MarshalIndent(uniq, "", "  ")
	log.Printf("found %d of %d companies", len(uniq), len(cands))
	return os.WriteFile(*out, append(b, '\n'), 0o644)
}

// mentions reports whether a board's postings name the company, so a
// generic slug ("remote", "block") is not credited to the wrong company.
func mentions(jobs []ats.Job, name string) bool {
	needle := strings.ToLower(name)
	for _, suffix := range []string{" inc", " labs", " ai", ".ai", " technologies", " health", " systems", ".io", ".com", " security", " financial"} {
		if n := strings.TrimSuffix(needle, suffix); len(n) >= 3 {
			needle = n
		}
	}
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

func crawl(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("crawl", flag.ExitOnError)
	list := fs.String("companies", "companies/companies.json", "companies to read")
	site := fs.String("site", "site", "site directory to write data/ and feeds/ into")
	prevPath := fs.String("prev", "", "previous jobs.json (default: the one in -site)")
	siteURL := fs.String("url", "https://arjunsingh-glitch.github.io/freshroles", "public URL of the site, for feeds")
	workers := fs.Int("workers", 8, "boards read at once")
	verbose := fs.Bool("v", false, "log every board")
	maxFailPct := fs.Int("max-fail-pct", 20, "fail (and publish nothing) if more boards than this percent fail")
	fs.Parse(args)

	raw, err := os.ReadFile(*list)
	if err != nil {
		return err
	}
	var companies []build.Company
	if err := json.Unmarshal(raw, &companies); err != nil {
		return err
	}
	if *prevPath == "" {
		*prevPath = *site + "/data/jobs.json"
	}
	prev, err := build.LoadPrevious(*prevPath)
	if err != nil {
		log.Printf("warn: ignoring previous data: %v", err)
		prev = build.EmptyPrevious()
	}

	client := ats.NewClient()
	results := make([]build.Result, len(companies))
	var wg sync.WaitGroup
	sem := make(chan struct{}, *workers)
	start := time.Now()
	for i, c := range companies {
		wg.Add(1)
		go func(i int, c build.Company) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			t0 := time.Now()
			p, err := client.Provider(c.ATS)
			var jobs []ats.Job
			if err == nil {
				for attempt := 0; attempt < 3; attempt++ {
					jobs, err = p.Fetch(ctx, c.Board)
					if err == nil || errors.Is(err, ats.ErrBoardNotFound) || ctx.Err() != nil {
						break
					}
					time.Sleep(time.Duration(attempt+1) * 3 * time.Second)
				}
			}
			if err != nil {
				log.Printf("warn: %s (%s/%s): %v", c.Name, c.ATS, c.Board, err)
			} else if *verbose {
				log.Printf("%-28s %5d jobs  %s", c.Name, len(jobs), time.Since(t0).Round(100*time.Millisecond))
			}
			results[i] = build.Result{Company: c, Jobs: jobs, Err: err}
		}(i, c)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}

	// A board that no longer exists (the company moved ATS) is not an outage:
	// log it so companies.json gets cleaned up, but don't let it stop the run.
	failed, gone := 0, 0
	for _, r := range results {
		switch {
		case errors.Is(r.Err, ats.ErrBoardNotFound):
			gone++
			log.Printf("gone: %s (%s/%s) no longer exists; remove it from %s", r.Company.Name, r.Company.ATS, r.Company.Board, *list)
		case r.Err != nil:
			failed++
		}
	}
	if failed*100 > len(companies)**maxFailPct {
		return fmt.Errorf("%d of %d boards failed; keeping the old data", failed, len(companies))
	}
	d, jobs := build.Build(results, prev, time.Now().UTC())
	if prev.Total > 0 && d.Stats.Jobs*100 < prev.Total*70 {
		return fmt.Errorf("only %d jobs, down from %d; keeping the old data", d.Stats.Jobs, prev.Total)
	}
	if err := build.Write(*site, *siteURL, d, jobs); err != nil {
		return err
	}
	log.Printf("%d jobs at %d companies (%d new since yesterday, %d with pay, %d sponsor visas, %d remote; %d boards failed, %d gone, %d carried over) in %s",
		d.Stats.Jobs, d.Stats.Companies, d.Stats.New24h, d.Stats.WithPay, d.Stats.VisaYes, d.Stats.Remote, failed, gone, d.Stats.CarriedOver,
		time.Since(start).Round(time.Second))
	return nil
}

func serve(args []string) error {
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	dir := fs.String("dir", "site", "directory to serve")
	addr := fs.String("addr", "127.0.0.1:8000", "listen address")
	fs.Parse(args)
	log.Printf("serving %s on http://%s", *dir, *addr)
	return http.ListenAndServe(*addr, http.FileServer(http.Dir(*dir)))
}
