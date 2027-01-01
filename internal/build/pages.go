package build

import (
	"bytes"
	"fmt"
	"html/template"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/arjunsinghdev/fledgeboard/internal/extract"
)

// Browse pages: a plain HTML page for every country, kind of job and both
// together (the same searches as the feeds), so search engines and people
// without JavaScript can find the jobs, plus a sitemap listing them. Each
// page shows the newest jobs and links into the site's live search.

// MinPageJobs is how many jobs a browse page needs to be written: thinner
// pages would only be noise for a search engine.
const MinPageJobs = 20

// PageJobs is how many of the newest jobs a browse page lists.
const PageJobs = 50

type pageJob struct {
	Title, Company, Location, Pay, Age, URL string
}

type pageLink struct {
	Href, Text string
	N          int
}

type page struct {
	Title, Heading, Description, Canonical, Root, Search, Updated, Image string
	Home, Browse                                                         string // absolute URLs, for the breadcrumb data
	N, Companies                                                         int
	Jobs                                                                 []pageJob
	Related, Countries, Roles, Popular                                   []pageLink
}

func pageSlug(feedFile string) string { return strings.TrimSuffix(feedFile, ".xml") }

// writePages writes site/jobs/<feed>/index.html for every feed with enough
// jobs, site/jobs/index.html, and site/sitemap.xml. Pages left from an
// earlier day that no longer qualify are removed.
func writePages(dir, siteURL string, feeds []Feed, d *Dataset, jobs []Job) error {
	root := filepath.Join(dir, "jobs")
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	updated := time.Unix(d.Generated, 0).UTC().Format("2 January 2006")
	newest := int(d.Generated / 86400)

	type built struct {
		f    Feed
		n    int
		cos  int
		list []pageJob
	}
	var pages []built
	for _, f := range feeds {
		switch f.File {
		case "all.xml": // the site's home page is that list
			continue
		case "software-engineering.xml", "ai-ml.xml", "india-freshers.xml": // the same as a role or country page
			continue
		}
		sl := pageSlug(f.File)
		// remote-only variants mostly repeat the same worldwide jobs on every
		// country's page; a search engine would see them as copies
		if strings.HasSuffix(sl, "-remote") && sl != "remote" {
			continue
		}
		// a country page lists jobs located there, not remote jobs open to
		// everyone, which would make every country's page alike
		match := f.Match
		if c := countryOf(sl); c != "" {
			ci := countryIndex(c)
			match = func(j Job) bool { return f.Match(j) && hasCountry(j, ci) }
		}
		b := built{f: f}
		seen := map[int]bool{}
		for _, j := range jobs {
			if !match(j) {
				continue
			}
			b.n++
			seen[j.Company] = true
			if len(b.list) < PageJobs {
				b.list = append(b.list, pageJob{j.Title, d.Companies[j.Company], j.Location, j.Pay, age(newest - j.PostedDay), j.URL})
			}
		}
		b.cos = len(seen)
		if b.n >= MinPageJobs {
			pages = append(pages, b)
		}
	}

	// links between pages: countries, roles, and the same country's other kinds
	var countries, roles, popular []pageLink
	byCountry := map[string][]pageLink{}
	for _, b := range pages {
		s := pageSlug(b.f.File)
		l := pageLink{Href: s + "/", Text: strings.TrimPrefix(b.f.Title, "New "), N: b.n}
		switch {
		case isCountryPage(s):
			countries = append(countries, l)
		case strings.HasPrefix(s, "role-"):
			roles = append(roles, l)
		case !strings.HasPrefix(s, "country-"):
			popular = append(popular, l)
		}
		if c := countryOf(s); c != "" {
			byCountry[c] = append(byCountry[c], l)
		}
	}
	sort.Slice(countries, func(a, b int) bool { return countries[a].N > countries[b].N })
	sort.Slice(roles, func(a, b int) bool { return roles[a].N > roles[b].N })

	keep := map[string]bool{}
	var urls []string
	for _, b := range pages {
		s := pageSlug(b.f.File)
		keep[s] = true
		title := strings.TrimPrefix(b.f.Title, "New ")
		title = strings.ToUpper(title[:1]) + title[1:]
		p := page{
			Title:       fmt.Sprintf("%s: %s open today | Fledgeboard", title, comma(b.n)),
			Heading:     title,
			Description: fmt.Sprintf("%s open %s at %s companies, read today from each company's own careers page. Salary, visa sponsorship and remote shown where the posting says so. Free, no sign-up.", comma(b.n), strings.ToLower(title[:1])+title[1:], comma(b.cos)),
			Canonical:   siteURL + "/jobs/" + s + "/",
			Root:        "../../",
			Search:      "../../" + b.f.Hash,
			Updated:     updated, Image: siteURL + "/assets/og.png",
			Home: siteURL + "/", Browse: siteURL + "/jobs/",
			N: b.n, Companies: b.cos,
			Jobs: b.list,
		}
		if c := countryOf(s); c != "" {
			for _, l := range byCountry[c] {
				if l.Href != s+"/" {
					p.Related = append(p.Related, pageLink{"../" + l.Href, l.Text, l.N})
				}
			}
		}
		for _, l := range first(countries, 12) {
			p.Countries = append(p.Countries, pageLink{"../" + l.Href, l.Text, l.N})
		}
		for _, l := range roles {
			p.Roles = append(p.Roles, pageLink{"../" + l.Href, l.Text, l.N})
		}
		if err := renderPage(filepath.Join(root, s, "index.html"), p); err != nil {
			return err
		}
		urls = append(urls, p.Canonical)
	}

	// the index of every page
	idx := page{
		Title:       "Browse jobs by country and kind | Fledgeboard",
		Heading:     "Browse jobs by country and kind",
		Description: fmt.Sprintf("%s jobs at %s companies, read today from their own careers pages. Browse by country and by kind of job. Free, no sign-up.", comma(d.Stats.Jobs), comma(d.Stats.Companies)),
		Canonical:   siteURL + "/jobs/",
		Root:        "../",
		Search:      "../",
		Updated:     updated, Image: siteURL + "/assets/og.png", Home: siteURL + "/",
		N: d.Stats.Jobs, Companies: d.Stats.Companies,
		Countries: countries, Roles: roles, Popular: popular,
	}
	if err := renderPage(filepath.Join(root, "index.html"), idx); err != nil {
		return err
	}

	// pages from an earlier day that no longer have enough jobs
	old, _ := os.ReadDir(root)
	for _, e := range old {
		if e.IsDir() && !keep[e.Name()] {
			if err := os.RemoveAll(filepath.Join(root, e.Name())); err != nil {
				return err
			}
		}
	}

	var sm bytes.Buffer
	sm.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n" + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` + "\n")
	lastmod := time.Unix(d.Generated, 0).UTC().Format("2006-01-02")
	for _, u := range append([]string{siteURL + "/", siteURL + "/resume/", siteURL + "/jobs/"}, urls...) {
		fmt.Fprintf(&sm, "<url><loc>%s</loc><lastmod>%s</lastmod></url>\n", template.HTMLEscapeString(u), lastmod)
	}
	sm.WriteString("</urlset>\n")
	return os.WriteFile(filepath.Join(dir, "sitemap.xml"), sm.Bytes(), 0o644)
}

func countryIndex(s string) int {
	for i, n := range countrySlugs() {
		if n == s {
			return i
		}
	}
	return -1
}

func hasCountry(j Job, ci int) bool {
	for _, c := range j.Countries {
		if c == ci {
			return true
		}
	}
	return false
}

// country-india, country-united-states: the country's own page, not a kind of job in it
func isCountryPage(s string) bool {
	c := countryOf(s)
	return c != "" && s == "country-"+c
}

// countryOf gives "india" for country-india-data and country-india, "" for role pages.
func countryOf(s string) string {
	if !strings.HasPrefix(s, "country-") {
		return ""
	}
	rest := strings.TrimPrefix(s, "country-")
	// the longest country slug that prefixes the rest
	best := ""
	for _, n := range countrySlugs() {
		if (rest == n || strings.HasPrefix(rest, n+"-")) && len(n) > len(best) {
			best = n
		}
	}
	return best
}

var slugsOnce []string

func countrySlugs() []string {
	if slugsOnce == nil {
		for _, n := range extract.CountryNames {
			slugsOnce = append(slugsOnce, slug(n))
		}
	}
	return slugsOnce
}

func first(l []pageLink, n int) []pageLink {
	if len(l) > n {
		return l[:n]
	}
	return l
}

func age(days int) string {
	switch {
	case days <= 0:
		return "today"
	case days == 1:
		return "1 day ago"
	case days < 30:
		return fmt.Sprintf("%d days ago", days)
	case days < 60:
		return "1 month ago"
	default:
		return fmt.Sprintf("%d months ago", days/30)
	}
}

func comma(n int) string {
	s := fmt.Sprint(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}

func renderPage(path string, p page) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	var b bytes.Buffer
	if err := pageTpl.Execute(&b, p); err != nil {
		return err
	}
	return os.WriteFile(path, b.Bytes(), 0o644)
}

var pageTpl = template.Must(template.New("page").Funcs(template.FuncMap{"comma": comma}).Parse(`<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Title}}</title>
<meta name="description" content="{{.Description}}">
<link rel="canonical" href="{{.Canonical}}">
<meta property="og:type" content="website">
<meta property="og:title" content="{{.Title}}">
<meta property="og:description" content="{{.Description}}">
<meta property="og:url" content="{{.Canonical}}">
<meta property="og:image" content="{{.Image}}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Fledgeboard","item":{{.Home}}},{{if .Browse}}{"@type":"ListItem","position":2,"name":"Browse jobs","item":{{.Browse}}},{"@type":"ListItem","position":3,"name":{{.Heading}},"item":{{.Canonical}}}{{else}}{"@type":"ListItem","position":2,"name":"Browse jobs","item":{{.Canonical}}}{{end}}]}</script>
<link rel="icon" href="{{.Root}}assets/favicon.svg" type="image/svg+xml">
<script>try { if (localStorage.getItem("fr_theme") === "light") document.documentElement.setAttribute("data-theme", "light"); } catch (e) {}</script>
<style>
@font-face { font-family: "Bricolage Grotesque"; src: url("{{.Root}}assets/fonts/bricolage-grotesque.woff2") format("woff2"); font-weight: 500 800; font-display: swap; }
:root { --bg: #f8f4ed; --panel: #fff; --panel2: #eee8dd; --line: #e3dccf; --text: #1b1915; --muted: #655f54; --accent: #c2410c; --accent-ink: #fff; --pay: #0b6e5f; --go: #c2410c; --shadow: 0 1px 2px rgba(27, 25, 21, .04), 0 6px 20px rgba(27, 25, 21, .05); --head: "Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color-scheme: light; }
:root[data-theme="dark"] { --bg: #131110; --panel: #1d1a18; --panel2: #2a2623; --line: #35302b; --text: #f8f1e7; --muted: #b0a798; --accent: #ff8a5c; --accent-ink: #2a0f04; --pay: #5fd3bf; --shadow: none; color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
a { color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.wrap { max-width: 960px; margin: 0 auto; padding: 0 16px 48px; }
.top { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; height: 64px; margin-bottom: clamp(24px, 5vw, 52px); }
.brand { justify-self: start; display: inline-flex; align-items: center; gap: 9px; font: 750 1.2rem var(--head); letter-spacing: -.02em; color: var(--text); text-decoration: none; }
.brand img { display: block; border-radius: 9px; }
.top nav { display: flex; gap: 2px; padding: 4px; border-radius: 999px; background: var(--panel2); white-space: nowrap; font-size: .92rem; font-weight: 600; }
.top nav a { padding: 6px 16px; border-radius: 999px; color: var(--muted); text-decoration: none; }
.top nav a:hover { color: var(--text); }
.top nav a.is-here { background: var(--text); color: var(--bg); }
.browse { justify-self: end; color: var(--muted); font-size: .92rem; font-weight: 550; text-decoration: none; }
.browse:hover { color: var(--text); }
@media (max-width: 640px) { .top { grid-template-columns: auto 1fr auto; gap: 8px; } .brand span { display: none; } .top nav { justify-self: center; } .top nav a { padding: 6px 10px; } }
h1 { font: 750 clamp(2.1rem, 5.6vw, 3.6rem)/1 var(--head); letter-spacing: -.045em; margin: 0 0 16px; overflow-wrap: anywhere; text-wrap: balance; }
.lede { color: var(--muted); margin: 0 0 20px; max-width: 44em; }
.cta { display: inline-block; background: var(--go); color: #fff; padding: 14px 22px; border-radius: 16px; font-weight: 700; text-decoration: none; }
.cta:hover { filter: brightness(1.1); }
h2 { font: 700 1.25rem var(--head); letter-spacing: -.02em; margin: 36px 0 12px; }
ol { list-style: none; padding: 0; margin: 0; border-radius: 22px; background: var(--panel); box-shadow: var(--shadow); overflow: hidden; }
li.job { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px 20px; padding: 17px 20px; }
li.job + li.job::before { content: ""; position: absolute; top: 0; left: 20px; right: 20px; height: 1px; background: var(--line); }
li.job:hover { background: color-mix(in srgb, var(--panel2) 55%, transparent); }
li.job a { grid-area: 1 / 1; font-size: 1.06rem; font-weight: 650; letter-spacing: -.01em; color: var(--text); text-decoration: none; overflow-wrap: anywhere; }
li.job:hover a { color: var(--accent); }
li.job a::after { content: ""; position: absolute; inset: 0; }
.meta { grid-area: 2 / 1; color: var(--muted); font-size: .92rem; overflow-wrap: anywhere; }
.meta b { color: var(--text); font-weight: 600; }
.age { grid-column: 2; justify-self: end; color: var(--muted); font-size: .86rem; line-height: 1.8; white-space: nowrap; }
.pay { grid-area: 1 / 2; justify-self: end; max-width: 340px; color: var(--pay); font-weight: 700; text-align: right; }
@media (max-width: 560px) { .pay { grid-area: 3 / 1 / auto / span 2; justify-self: start; max-width: none; margin-top: 4px; text-align: left; } .age { grid-area: 1 / 2; } }
.links { display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0; list-style: none; }
.links a { display: inline-block; border: 1px solid var(--line); border-radius: 999px; padding: 7px 14px; font-size: .9rem; font-weight: 550; text-decoration: none; color: var(--text); transition: border-color .2s; }
.links a::first-letter { text-transform: uppercase; }
.links a:hover { border-color: var(--accent); color: var(--accent); }
.links span { color: var(--muted); font-weight: 400; font-variant-numeric: tabular-nums; }
footer { margin-top: 56px; padding-top: 24px; border-top: 1px solid var(--line); color: var(--muted); font-size: .85rem; }
footer nav { display: flex; flex-wrap: wrap; gap: 4px 24px; margin-bottom: 12px; font-size: .92rem; }
footer nav a { padding: 5px 0; color: var(--text); font-weight: 550; text-decoration: none; }
footer nav a:hover { color: var(--accent); }
footer p { margin: 0; }
</style>
</head>
<body>
<div class="wrap">
<header class="top"><a class="brand" href="{{.Root}}"><img src="{{.Root}}assets/favicon.svg" alt="" width="28" height="28"><span>fledgeboard</span></a><nav aria-label="Fledgeboard"><a href="{{.Root}}" class="is-here">Jobs</a><a href="{{.Root}}resume/">Resume</a><a href="https://fledgeboard-interview.web.app/">Interview</a></nav><a class="browse" href="{{.Root}}jobs/">Browse</a></header>
<h1>{{.Heading}}</h1>
<p class="lede">{{comma .N}} open at {{comma .Companies}} companies, read on {{.Updated}} from each company's own careers page. Every job links to the company's own application page.</p>
<a class="cta" href="{{.Search}}">Search and filter these on Fledgeboard &rarr;</a>
{{if .Jobs}}<h2>Newest</h2>
<ol>{{range .Jobs}}
<li class="job"><a href="{{.URL}}" rel="nofollow noopener" target="_blank">{{.Title}}</a>
<div class="meta"><b>{{.Company}}</b>{{if .Location}} · {{.Location}}{{end}}</div><span class="age">{{.Age}}</span>{{if .Pay}}<span class="pay">{{.Pay}}</span>{{end}}</li>{{end}}
</ol>{{end}}
{{if .Popular}}<h2>Popular</h2>
<ul class="links">{{range .Popular}}<li><a href="{{.Href}}">{{.Text}} <span>{{comma .N}}</span></a></li>{{end}}</ul>{{end}}
{{if .Related}}<h2>More in this country</h2>
<ul class="links">{{range .Related}}<li><a href="{{.Href}}">{{.Text}} <span>{{comma .N}}</span></a></li>{{end}}</ul>{{end}}
{{if .Roles}}<h2>By kind of job</h2>
<ul class="links">{{range .Roles}}<li><a href="{{.Href}}">{{.Text}} <span>{{comma .N}}</span></a></li>{{end}}</ul>{{end}}
{{if .Countries}}<h2>By country</h2>
<ul class="links">{{range .Countries}}<li><a href="{{.Href}}">{{.Text}} <span>{{comma .N}}</span></a></li>{{end}}</ul>{{end}}
<footer>
<nav aria-label="Footer"><a href="{{.Root}}">Search all jobs</a><a href="{{.Root}}jobs/">Jobs by country</a><a href="https://github.com/arjunsinghdev/fledgeboard" target="_blank" rel="noopener">GitHub</a><a href="https://github.com/arjunsinghdev/fledgeboard-feedback/issues" target="_blank" rel="noopener">Send feedback</a></nav>
<p>Fledgeboard is free and needs no account. Not affiliated with any company listed; check details on the original posting.</p>
</footer>
</div>
</body>
</html>
`))
