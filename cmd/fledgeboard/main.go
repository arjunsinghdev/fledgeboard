// Command fledgeboard reads the public job boards of every tracked company
// and writes the static site's data. Run daily by GitHub Actions.
//
//	fledgeboard yc         list Y Combinator startups that are likely hiring, as candidates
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
