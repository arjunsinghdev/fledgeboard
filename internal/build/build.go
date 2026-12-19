// Package build turns the jobs read from every board into the files the
// site serves: one compact JSON dataset the browser searches, and RSS feeds
// for the most useful searches. No server and no database: the site is
// static and costs nothing to host.
package build

import (
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/arjunsinghdev/freshroles/internal/ats"
	"github.com/arjunsinghdev/freshroles/internal/extract"
)

// Company is one tracked careers page.
type Company struct {
	Name  string `json:"name"`
	ATS   string `json:"ats"`
	Board string `json:"board"`
	Small bool   `json:"small,omitempty"` // hand-picked as a young startup with a small team
}

// Key identifies a company across runs.
func (c Company) Key() string { return c.ATS + "/" + c.Board }

// Result is what one board returned.
type Result struct {
	Company Company
	Jobs    []ats.Job
	Err     error
}

// Flags on a job.
const (
	FlagRemote = 1 << iota
	FlagVisaYes
	FlagVisaNo
	FlagFresher // open to people with 0-1 years of full-time experience
)

// Dataset is the JSON file the site loads. Jobs are arrays, not objects, to
// keep the download small; the field order is in Fields.
type Dataset struct {
	Version      int      `json:"v"`
	Generated    int64    `json:"generated"`
	Fields       []string `json:"fields"`
	Companies    []string `json:"companies"`
	Keys         []string `json:"company_keys"`  // ats/board of each company, for the next run
	CompanyJobs  []int    `json:"company_jobs"`  // open roles per company
	CompanySeen  []int    `json:"company_seen"`  // last day each company's board was read, for carry-over
	CompanySmall []bool   `json:"company_small"` // startups and small teams: fewer applicants per role
	CompanyURLs  []string `json:"company_urls"`  // each company's job link with "{id}" for the job id; a job whose url is "" uses it
	Levels       []string `json:"levels"`
	Categories   []string `json:"categories"`
	Regions      []string `json:"regions"`
	Countries    []string `json:"countries"`
	CountryRegs  []int    `json:"country_regions"` // region bits whose remote jobs are open to each country
	Tags         []string `json:"tags"`
	Jobs         [][]any  `json:"jobs"`
	Stats        Stats    `json:"stats"`
}

// Stats are shown on the page.
type Stats struct {
	Jobs         int `json:"jobs"`
	Companies    int `json:"companies"`
	New24h       int `json:"new_24h"`
	WithPay      int `json:"with_pay"`
	VisaYes      int `json:"visa_yes"`
	Fresher      int `json:"fresher"`
	Remote       int `json:"remote"`
	FailedBoards int `json:"failed_boards"`
	CarriedOver  int `json:"carried_over"` // boards that failed today and show yesterday's jobs
}

// Fields is the order of values in each job array.
var Fields = []string{"id", "company", "title", "location", "flags", "regions", "level", "category", "pay_min", "pay_max", "pay", "posted_day", "tags", "url", "exp", "countries"}

// Job is one row in the dataset, before it is flattened.
type Job struct {
	ID        string
	Company   int
	Title     string
	Location  string
	Flags     int
	Regions   int
	Level     int
	Category  int
	PayMin    int // dollars a year, 0 if unknown
	PayMax    int
	Pay       string
	PostedDay int // days since 1970-01-01, UTC
	Tags      []int
	URL       string
	Exp       int // years of experience asked for, -1 if not stated
	Countries []int
}

func (j Job) row(urlTpl string) []any {
	url := j.URL
	if urlTpl != "" && expandURL(urlTpl, j.ID) == url {
		url = "" // the site rebuilds it from the company's pattern
	}
	return []any{j.ID, j.Company, j.Title, j.Location, j.Flags, j.Regions, j.Level, j.Category, j.PayMin, j.PayMax, j.Pay, j.PostedDay, j.Tags, url, j.Exp, j.Countries}
}

// urlPattern is a job's link with its id replaced by "{id}", or "" if the
// link doesn't hold the id.
func urlPattern(url, id string) string {
	if len(id) < 4 || strings.Contains(url, "{id}") || !strings.Contains(url, id) {
		return ""
	}
	return strings.ReplaceAll(url, id, "{id}")
}

func expandURL(tpl, id string) string { return strings.ReplaceAll(tpl, "{id}", id) }

// companyURLs picks, for each company, the link pattern most of its jobs follow.
func companyURLs(companies int, jobs []Job) []string {
	counts := make([]map[string]int, companies)
	for _, j := range jobs {
		if p := urlPattern(j.URL, j.ID); p != "" {
			if counts[j.Company] == nil {
				counts[j.Company] = map[string]int{}
			}
			counts[j.Company][p]++
		}
	}
	out := make([]string, companies)
	for i, m := range counts {
		best := 0
		for p, n := range m {
			if n > best || (n == best && p < out[i]) {
				out[i], best = p, n
			}
		}
	}
	return out
}

// Previous is what the last published dataset said: the posted day of every
// job (so a job with no date keeps the day it was first seen, instead of
// looking new every day) and every board's rows (so a board that fails today
// keeps yesterday's jobs on the site).
type Previous struct {
	Days   map[string]int   // company key + "#" + job id -> posted day
	Boards map[string][]Job // company key -> its jobs
	Seen   map[string]int   // company key -> last day its board was read
	Total  int
}

// EmptyPrevious is used on the first run.
func EmptyPrevious() Previous {
	return Previous{Days: map[string]int{}, Boards: map[string][]Job{}, Seen: map[string]int{}}
}

// LoadPrevious reads an earlier dataset. A missing file gives an empty one.
func LoadPrevious(path string) (Previous, error) {
	prev := EmptyPrevious()
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return prev, nil
	}
	if err != nil {
		return prev, err
	}
	var d struct {
		Fields []string `json:"fields"`
		Keys   []string `json:"company_keys"`
		URLs   []string `json:"company_urls"`
		Tags   []string `json:"tags"`
		Jobs   [][]any  `json:"jobs"`
		Seen   []int    `json:"company_seen"`
	}
	if err := json.Unmarshal(b, &d); err != nil {
		return prev, fmt.Errorf("previous dataset: %w", err)
	}
	for i, k := range d.Keys {
		if i < len(d.Seen) {
			prev.Seen[k] = d.Seen[i]
		}
	}
	col := map[string]int{}
	for i, f := range d.Fields {
		col[f] = i
	}
	for _, f := range Fields[:14] { // "exp" came later; old files may lack it
		if _, ok := col[f]; !ok {
			return prev, fmt.Errorf("previous dataset has no field %q", f)
		}
	}
	tagIndex := map[string]int{}
	for i, t := range extract.Techs {
		tagIndex[t.Label] = i
	}
	str := func(r []any, f string) string { v, _ := r[col[f]].(string); return v }
	num := func(r []any, f string) int { v, _ := r[col[f]].(float64); return int(v) }
	for _, r := range d.Jobs {
		if len(r) < len(d.Fields) {
			continue
		}
		ci := num(r, "company")
		if ci < 0 || ci >= len(d.Keys) {
			continue
		}
		key := d.Keys[ci]
		j := Job{
			ID: str(r, "id"), Title: str(r, "title"), Location: str(r, "location"),
			Flags: num(r, "flags"), Regions: num(r, "regions"), Level: num(r, "level"), Category: num(r, "category"),
			PayMin: num(r, "pay_min"), PayMax: num(r, "pay_max"), Pay: str(r, "pay"),
			PostedDay: num(r, "posted_day"), URL: str(r, "url"), Tags: []int{}, Exp: -1,
		}
		if j.URL == "" && ci < len(d.URLs) && d.URLs[ci] != "" {
			j.URL = expandURL(d.URLs[ci], j.ID)
		}
		if i, ok := col["exp"]; ok && i < len(r) {
			j.Exp = num(r, "exp")
		}
		// countries came later; work them out again from the stored location
		j.Countries = extract.JobCountries(strings.Split(j.Location, " · "))
		if tags, ok := r[col["tags"]].([]any); ok {
			for _, t := range tags {
				if i, ok := t.(float64); ok && int(i) < len(d.Tags) {
					if ni, ok := tagIndex[d.Tags[int(i)]]; ok {
						j.Tags = append(j.Tags, ni)
					}
				}
			}
		}
		prev.Days[key+"#"+j.ID] = j.PostedDay
		prev.Boards[key] = append(prev.Boards[key], j)
		prev.Total++
	}
	return prev, nil
}

// MaxCarryDays is how long a failing board keeps its last jobs on the site.
const MaxCarryDays = 3

// Build makes the dataset from every board's jobs.
func Build(results []Result, prev Previous, now time.Time) (*Dataset, []Job) {
	today := int(now.Unix() / 86400)
	d := &Dataset{
		Version: 1, Generated: now.Unix(), Fields: Fields,
		Levels: extract.LevelNames, Categories: extract.CategoryNames, Regions: extract.RegionNames, Countries: extract.CountryNames, CountryRegs: extract.CountryRegions,
	}
	for _, t := range extract.Techs {
		d.Tags = append(d.Tags, t.Label)
	}
	tagIndex := map[string]int{}
	for i, t := range d.Tags {
		tagIndex[t] = i
	}

	var jobs []Job
	for _, r := range results {
		if errors.Is(r.Err, ats.ErrBoardNotFound) {
			continue // the board is gone (the company moved): its jobs go too
		}
		if r.Err != nil {
			d.Stats.FailedBoards++
			// a temporary failure should not wipe a company off the site, but
			// a board failing for days should not keep dead links up either
			seen, ok := prev.Seen[r.Company.Key()]
			if !ok {
				seen = today - 1 // data from before company_seen existed
			}
			if old := prev.Boards[r.Company.Key()]; len(old) > 0 && today-seen <= MaxCarryDays {
				ci := len(d.Companies)
				d.Companies = append(d.Companies, r.Company.Name)
				d.Keys = append(d.Keys, r.Company.Key())
				d.CompanySeen = append(d.CompanySeen, seen)
				for _, j := range old {
					j.Company = ci
					jobs = append(jobs, j)
				}
				d.Stats.CarriedOver++
			}
			continue
		}
		if len(r.Jobs) == 0 {
			continue
		}
		ci := len(d.Companies)
		d.Companies = append(d.Companies, r.Company.Name)
		d.Keys = append(d.Keys, r.Company.Key())
		d.CompanySeen = append(d.CompanySeen, today)
		for _, j := range r.Jobs {
			if j.Title == "" || !strings.HasPrefix(j.URL, "https://") {
				continue
			}
			text := j.Title + "\n" + j.Description
			job := Job{
				ID: j.ID, Company: ci, Title: j.Title,
				Location:  strings.Join(limit(distinct(j.Locations), 3), " · "),
				Regions:   extract.Regions(j.Locations),
				Countries: extract.JobCountries(j.Locations),
				Level:     extract.Level(j.Title, j.Employment),
				Category:  extract.Category(j.Title, j.Department),
				URL:       j.URL,
			}
			if extract.Remote(j.Remote, j.Title, j.Locations) {
				job.Flags |= FlagRemote
			}
			job.Exp = extract.Experience(j.Description)
			if extract.Fresher(job.Level, job.Exp, j.Title+"\n"+j.Description) {
				job.Flags |= FlagFresher
			}
			switch extract.Visa(j.Description) {
			case extract.VisaYes:
				job.Flags |= FlagVisaYes
			case extract.VisaNo:
				job.Flags |= FlagVisaNo
			}
			var pay *extract.Pay
			if s := j.Salary; s != nil {
				pay = extract.MakePay(s.Min, s.Max, s.Currency, s.Interval)
			}
			if pay == nil {
				pay = extract.PayFromText(j.Description)
				// a bare "$" outside the US is likely pesos, Canadian or
				// Australian dollars: better no salary than a wrong one
				if pay != nil && pay.BareDollar && job.Regions != 0 && job.Regions&(extract.RegionUS|extract.RegionAnywhere) == 0 {
					pay = nil
				}
			}
			if pay != nil {
				job.PayMin, job.PayMax, job.Pay = pay.MinUSD, pay.MaxUSD, pay.Text
			}
			key := r.Company.Key() + "#" + j.ID
			switch {
			case !j.PostedAt.IsZero():
				job.PostedDay = int(j.PostedAt.Unix() / 86400)
			case prev.Days[key] > 0:
				job.PostedDay = prev.Days[key]
			default:
				job.PostedDay = today
			}
			if job.PostedDay > today {
				job.PostedDay = today
			}
			tags := extract.TechTags(text)
			for _, t := range limit(tags, 16) {
				job.Tags = append(job.Tags, tagIndex[t])
			}
			if job.Tags == nil {
				job.Tags = []int{}
			}
			jobs = append(jobs, job)
		}
	}

	// newest first, then company, so the default view is "what's new"
	sort.SliceStable(jobs, func(a, b int) bool {
		if jobs[a].PostedDay != jobs[b].PostedDay {
			return jobs[a].PostedDay > jobs[b].PostedDay
		}
		return jobs[a].Company < jobs[b].Company
	})
	d.CompanyJobs = make([]int, len(d.Companies))
	for _, j := range jobs {
		d.CompanyJobs[j.Company]++
	}
	small := map[string]bool{}
	for _, r := range results {
		small[r.Company.Key()] = r.Company.Small
	}
	d.CompanySmall = make([]bool, len(d.Companies))
	for i, k := range d.Keys {
		// a hand-picked startup that has not grown big; open roles alone say
		// nothing (famous companies with few openings still get flooded)
		d.CompanySmall[i] = small[k] && d.CompanyJobs[i] < 60
	}
	d.CompanyURLs = companyURLs(len(d.Companies), jobs)
	companiesWithJobs := map[int]bool{}
	for _, j := range jobs {
		d.Jobs = append(d.Jobs, j.row(d.CompanyURLs[j.Company]))
		companiesWithJobs[j.Company] = true
		if j.PostedDay >= today-1 {
			d.Stats.New24h++
		}
		if j.PayMax > 0 {
			d.Stats.WithPay++
		}
		if j.Flags&FlagVisaYes != 0 {
			d.Stats.VisaYes++
		}
		if j.Flags&FlagFresher != 0 {
			d.Stats.Fresher++
		}
		if j.Flags&FlagRemote != 0 {
			d.Stats.Remote++
		}
	}
	d.Stats.Jobs = len(jobs)
	d.Stats.Companies = len(companiesWithJobs)
	return d, jobs
}

// distinct drops locations already named inside an earlier one, e.g.
// "Menlo Park, CA" after "Menlo Park, CA; New York, NY".
func distinct(locs []string) []string {
	var out []string
	for _, l := range locs {
		dup := false
		for _, o := range out {
			if strings.Contains(strings.ToLower(o), strings.ToLower(l)) {
				dup = true
				break
			}
		}
		if !dup {
			out = append(out, l)
		}
	}
	return out
}

func limit(s []string, n int) []string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// FirstJobs is how many of the newest jobs go in first.json: one page of the site's list.
const FirstJobs = 40

// Write saves the dataset (with the company keys the next run needs) and
// the RSS feeds under dir.
func Write(dir, siteURL string, d *Dataset, jobs []Job) error {
	if err := os.MkdirAll(filepath.Join(dir, "data"), 0o755); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Join(dir, "feeds"), 0o755); err != nil {
		return err
	}
	b, err := json.Marshal(d)
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "data", "jobs.json"), b, 0o644); err != nil {
		return err
	}
	// the newest jobs alone, so the page has a list to show while jobs.json downloads
	first := *d
	first.Jobs = d.Jobs[:min(len(d.Jobs), FirstJobs)]
	if b, err = json.Marshal(first); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "data", "first.json"), b, 0o644); err != nil {
		return err
	}
	stats, _ := json.Marshal(struct {
		Generated int64 `json:"generated"`
		Stats
	}{d.Generated, d.Stats})
	if err := os.WriteFile(filepath.Join(dir, "data", "stats.json"), stats, 0o644); err != nil {
		return err
	}
	for _, f := range Feeds {
		if err := writeFeed(filepath.Join(dir, "feeds", f.File), siteURL, f, d, jobs); err != nil {
			return err
		}
	}
	return nil
}

// Feed is a saved search published as RSS.
type Feed struct {
	File, Title, Hash string
	Match             func(Job) bool
}

// Feeds are the searches people subscribe to most.
var Feeds = []Feed{
	{"all.xml", "Every new job", "", func(Job) bool { return true }},
	{"remote.xml", "New remote jobs", "#remote=1", func(j Job) bool { return j.Flags&FlagRemote != 0 }},
	{"entry-level.xml", "New jobs for freshers (intern, new grad, 0-1 years)", "#fresher=1", func(j Job) bool { return j.Flags&FlagFresher != 0 }},
	{"india-freshers.xml", "New fresher jobs in India", "#region=16&fresher=1", func(j Job) bool {
		return j.Flags&FlagFresher != 0 && j.Regions&(extract.RegionIndia|extract.RegionAnywhere) != 0
	}},
	{"data-analyst.xml", "New data analyst jobs", "#q=analyst&cat=3", func(j Job) bool { return j.Category == 3 && strings.Contains(strings.ToLower(j.Title), "analyst") }},
	{"visa-sponsorship.xml", "New jobs that sponsor visas", "#visa=1", func(j Job) bool { return j.Flags&FlagVisaYes != 0 }},
	{"software-engineering.xml", "New software engineering jobs", "#cat=1", func(j Job) bool { return j.Category == 1 }},
	{"ai-ml.xml", "New AI / ML jobs", "#cat=2", func(j Job) bool { return j.Category == 2 }},
}

type rss struct {
	XMLName xml.Name `xml:"rss"`
	Version string   `xml:"version,attr"`
	Channel struct {
		Title       string    `xml:"title"`
		Link        string    `xml:"link"`
		Description string    `xml:"description"`
		Items       []rssItem `xml:"item"`
	} `xml:"channel"`
}

type rssItem struct {
	Title       string `xml:"title"`
	Link        string `xml:"link"`
	GUID        string `xml:"guid"`
	PubDate     string `xml:"pubDate"`
	Description string `xml:"description"`
}

func writeFeed(path, siteURL string, f Feed, d *Dataset, jobs []Job) error {
	var r rss
	r.Version = "2.0"
	r.Channel.Title = "Freshroles: " + f.Title
	r.Channel.Link = siteURL + "/" + f.Hash
	r.Channel.Description = f.Title + ", straight from company careers pages. Updated daily."
	newest := int(d.Generated / 86400)
	for _, j := range jobs {
		// everything from the last two days (so a daily reader misses
		// nothing), and at least 100 items so quiet feeds are not empty
		n := len(r.Channel.Items)
		if n >= 1000 || (n >= 100 && j.PostedDay < newest-1) {
			break
		}
		if !f.Match(j) {
			continue
		}
		desc := d.Companies[j.Company] + " · " + j.Location
		if j.Pay != "" {
			desc += " · " + j.Pay
		}
		r.Channel.Items = append(r.Channel.Items, rssItem{
			Title:       j.Title + " at " + d.Companies[j.Company],
			Link:        j.URL,
			GUID:        j.URL,
			PubDate:     time.Unix(int64(j.PostedDay)*86400, 0).UTC().Format(time.RFC1123Z),
			Description: desc,
		})
	}
	b, err := xml.MarshalIndent(r, "", " ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append([]byte(xml.Header), b...), 0o644)
}
