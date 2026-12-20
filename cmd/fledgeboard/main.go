// Command fledgeboard reads the public job boards of every tracked company
// and writes the static site's data. Run daily by GitHub Actions.
//
//	fledgeboard yc         list Y Combinator startups still running, as candidates
//	fledgeboard discover   find which ATS hosts each candidate company
//	fledgeboard crawl      read every board and write site/data and site/feeds
//	fledgeboard serve      serve the site locally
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
	"strings"
	"sync"
	"time"

	"github.com/arjunsinghdev/fledgeboard/internal/ats"
	"github.com/arjunsinghdev/fledgeboard/internal/build"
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
	case "yc":
		err = ycList(ctx, os.Args[2:])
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
		log.Fatal("fledgeboard: ", err)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: fledgeboard yc|discover|crawl|serve [flags]  (-h for flags)")
	os.Exit(2)
}

func crawl(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("crawl", flag.ExitOnError)
	list := fs.String("companies", "companies/companies.json", "companies to read")
	site := fs.String("site", "site", "site directory to write data/ and feeds/ into")
	prevPath := fs.String("prev", "", "previous jobs.json (default: the one in -site)")
	siteURL := fs.String("url", "https://arjunsinghdev.github.io/fledgeboard", "public URL of the site, for feeds")
	workers := fs.Int("workers", 8, "boards read at once")
	verbose := fs.Bool("v", false, "log every board")
	details := fs.Int("details", 6000, "most job descriptions each hiring system may read one request at a time in this run (boards that list jobs without text); the rest are read on later runs")
	offline := fs.Bool("offline", false, "read no board: rebuild the data from the previous dataset for the companies still listed (drops a company removed from the list at once)")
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

	if *offline {
		if prev.Total == 0 {
			return fmt.Errorf("-offline needs a previous dataset with jobs in it: %s has none", *prevPath)
		}
		// every company still listed keeps the rows and the day it was last
		// read; one no longer listed is gone
		results := make([]build.Result, len(companies))
		for i, c := range companies {
			rows := prev.Boards[c.Key()]
			if rows == nil {
				rows = []build.Job{}
			}
			results[i] = build.Result{Company: c, Rows: rows, Seen: prev.Seen[c.Key()]}
		}
		now := time.Now().UTC()
		if prev.Generated > 0 {
			// nothing was read: the data is as old as it was. One second on,
			// so a page holding pieces of the old build can tell them apart
			// (dropping a company renumbers the rest)
			now = time.Unix(prev.Generated+1, 0).UTC()
		}
		d, jobs := build.Build(results, prev, now)
		if prev.Total > 0 && d.Stats.Jobs*100 < prev.Total*70 {
			return fmt.Errorf("only %d jobs, down from %d: is %s complete? keeping the old data", d.Stats.Jobs, prev.Total, *list)
		}
		if err := build.Write(*site, *siteURL, d, jobs); err != nil {
			return err
		}
		log.Printf("rebuilt without reading any board: %d jobs at %d companies (was %d jobs)", d.Stats.Jobs, d.Stats.Companies, prev.Total)
		return nil
	}

	client := ats.NewClient()
	if client.DetailBudget = *details; *details <= 0 {
		client.DetailBudget = -1 // the flag's 0 means none; the client's 0 means no limit
	}
	results := make([]build.Result, len(companies))
	var wg sync.WaitGroup
	sem := make(chan struct{}, *workers)
	slow := make(chan struct{}, 8)
	start := time.Now()
	now := start.UTC()
	for i, c := range companies {
		wg.Add(1)
		go func(i int, c build.Company) {
			defer wg.Done()
			p, err := client.Provider(c.ATS)
			// A board that costs a request per description spends most of
			// its time waiting for its host's turn. Those get a few workers
			// of their own, so they cannot hold up the other boards.
			pool := sem
			if _, ok := p.(ats.DetailProvider); ok {
				pool = slow
			}
			pool <- struct{}{}
			defer func() { <-pool }()
			t0 := time.Now()
			var jobs []ats.Job
			if err == nil {
				for attempt := 0; attempt < 3; attempt++ {
					if dp, ok := p.(ats.DetailProvider); ok {
						// only jobs not read before cost a request each
						jobs, err = dp.FetchNew(ctx, c.Board, func(id string) bool { return prev.Read(c.Key(), id) })
					} else {
						jobs, err = p.Fetch(ctx, c.Board)
					}
					if err == nil || errors.Is(err, ats.ErrBoardNotFound) || errors.Is(err, ats.ErrHostDown) || ctx.Err() != nil {
						break
					}
					if attempt < 2 {
						time.Sleep(time.Duration(attempt+1) * 3 * time.Second)
					}
				}
			}
			if err != nil {
				log.Printf("warn: %s (%s/%s): %v", c.Name, c.ATS, c.Board, err)
			} else if *verbose {
				log.Printf("%-28s %5d jobs  %s", c.Name, len(jobs), time.Since(t0).Round(100*time.Millisecond))
			}
			// read each board into rows here and let its text go
			res := build.Result{Company: c, Err: err}
			if err == nil {
				res.Rows = build.Rows(jobs, c.Key(), prev, now)
			}
			results[i] = res
		}(i, c)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}

	// A board that no longer exists (the company moved ATS) is not an outage:
	// log it so companies.json gets cleaned up, but don't let it stop the run.
	failed, gone := 0, 0
	boards, bad, gaveUp := map[string]int{}, map[string]int{}, map[string]bool{}
	for _, r := range results {
		boards[r.Company.ATS]++
		switch {
		case errors.Is(r.Err, ats.ErrBoardNotFound):
			gone++
			log.Printf("gone: %s (%s/%s) no longer exists; remove it from %s", r.Company.Name, r.Company.ATS, r.Company.Board, *list)
		case r.Err != nil:
			failed++
			bad[r.Company.ATS]++
			if errors.Is(r.Err, ats.ErrHostDown) {
				gaveUp[r.Company.ATS] = true
			}
		}
	}
	// One provider having a bad day (throttling, an outage) must not cost the
	// day's update: its boards keep yesterday's jobs, and the rest is fresh.
	// More than one down, or failures spread over the others, is our problem
	// or the network's, and nothing is published.
	down, rest, restFailed := "", len(companies), failed
	for name, n := range bad {
		// most of its boards failed, or its site was given up on part-way
		if (n*2 > boards[name] || gaveUp[name]) && n > bad[down] {
			down = name
		}
	}
	if down != "" {
		rest, restFailed = rest-boards[down], restFailed-bad[down]
		log.Printf("warn: %s is down (%d of its %d boards failed); its boards keep their last jobs", down, bad[down], boards[down])
	}
	if restFailed*100 > rest**maxFailPct {
		return fmt.Errorf("%d of %d boards failed; keeping the old data", failed, len(companies))
	}
	d, jobs := build.Build(results, prev, now)
	if prev.Total > 0 && d.Stats.Jobs*100 < prev.Total*70 {
		return fmt.Errorf("only %d jobs, down from %d; keeping the old data", d.Stats.Jobs, prev.Total)
	}
	// A provider that stays down loses its jobs once they are too old to carry
	// over. Publishing that would quietly drop a large part of the site, so
	// stop instead: the old data stays up and the failed run says why.
	was, is := map[string]int{}, map[string]int{}
	for key, rows := range prev.Boards {
		was[strings.SplitN(key, "/", 2)[0]] += len(rows)
	}
	for _, j := range jobs {
		is[strings.SplitN(d.Keys[j.Company], "/", 2)[0]]++
	}
	for name, n := range was {
		if n >= 1000 && is[name]*2 < n {
			return fmt.Errorf("%s has %d jobs, down from %d; keeping the old data", name, is[name], n)
		}
	}
	if err := build.Write(*site, *siteURL, d, jobs); err != nil {
		return err
	}
	log.Printf("%d jobs at %d companies (%d new since yesterday, %d with pay, %d sponsor visas, %d remote, %d at YC startups; %d boards failed, %d gone, %d carried over) in %s",
		d.Stats.Jobs, d.Stats.Companies, d.Stats.New24h, d.Stats.WithPay, d.Stats.VisaYes, d.Stats.Remote, d.Stats.YC, failed, gone, d.Stats.CarriedOver,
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
