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
	"html"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/arjunsinghdev/fledgeboard/internal/ats"
	"github.com/arjunsinghdev/fledgeboard/internal/extract"
)

// Company is one tracked careers page.
type Company struct {
	Name  string `json:"name"`
	ATS   string `json:"ats"`
	Board string `json:"board"`
	Small bool   `json:"small,omitempty"` // a young startup with a small team: hand-picked, or 50 people or fewer on YC's list
	YC    bool   `json:"yc,omitempty"`    // funded by Y Combinator
}

// Key identifies a company across runs.
func (c Company) Key() string { return c.ATS + "/" + c.Board }

// Result is what one board returned.
type Result struct {
	Company Company
	Jobs    []ats.Job
	// Rows are the jobs already read into dataset rows (see Rows). A crawl
	// fills these as each board arrives and drops Jobs, so the text of a
	// few hundred thousand postings is never all in memory at once.
	Rows []Job
	// Seen is the day the board was last read, when that was not today (a
	// rebuild from the previous dataset); 0 means today.
	Seen int
	Err  error
}

// Rows reads one board's postings into dataset rows, as Build would.
func Rows(jobs []ats.Job, companyKey string, prev Previous, now time.Time) []Job {
	today := int(now.Unix() / 86400)
	tagIndex := techIndex()
	rows := make([]Job, 0, len(jobs))
	for _, j := range jobs {
		if j.Title == "" || !strings.HasPrefix(j.URL, "https://") {
			continue
		}
		rows = append(rows, makeJob(j, 0, companyKey, prev, today, tagIndex))
	}
	return rows
}

var techIndex = sync.OnceValue(func() map[string]int {
	m := map[string]int{}
	for i, t := range extract.Techs {
		m[t.Label] = i
	}
	return m
})

// Flags on a job.
const (
	FlagRemote = 1 << iota
	FlagVisaYes
	FlagVisaNo
	FlagFresher // open to people with 0-1 years of full-time experience
	// FlagNoDetail: the posting's text has not been read yet (its board lists
	// jobs without it, and the run's allowance ran out), so pay, visa,
	// experience and tech are unknown rather than absent.
	FlagNoDetail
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
	CompanyYC    []bool   `json:"company_yc"`    // funded by Y Combinator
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
	YC           int `json:"yc"` // jobs at Y Combinator startups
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
	Rows   map[string]Job   // company key + "#" + job id -> its row
	Seen   map[string]int   // company key -> last day its board was read
	Total  int
	// Generated is when that dataset was written, in Unix seconds.
	Generated int64
}

// EmptyPrevious is used on the first run.
func EmptyPrevious() Previous {
	return Previous{Days: map[string]int{}, Boards: map[string][]Job{}, Rows: map[string]Job{}, Seen: map[string]int{}}
}

// Read reports whether the text of that job was read on an earlier run, so
// a board that charges a request per description need not be asked again.
func (p Previous) Read(companyKey, id string) bool {
	j, ok := p.Rows[companyKey+"#"+id]
	return ok && j.Flags&FlagNoDetail == 0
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
		Generated int64    `json:"generated"`
		Fields    []string `json:"fields"`
		Keys      []string `json:"company_keys"`
		URLs      []string `json:"company_urls"`
		Tags      []string `json:"tags"`
		Jobs      [][]any  `json:"jobs"`
		Seen      []int    `json:"company_seen"`
	}
	if err := json.Unmarshal(b, &d); err != nil {
		return prev, fmt.Errorf("previous dataset: %w", err)
	}
	prev.Generated = d.Generated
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
		// jobs whose details were read on an earlier day keep this location, so tidy it too
		j.Location = strings.Join(distinct(strings.Split(j.Location, " · ")), " · ")
		if j.URL == "" && ci < len(d.URLs) && d.URLs[ci] != "" {
			j.URL = expandURL(d.URLs[ci], j.ID)
		}
		if i, ok := col["exp"]; ok && i < len(r) {
			j.Exp = num(r, "exp")
		}
		// countries came later; work them out again from the stored location
		j.Countries = extract.JobCountries(strings.Split(j.Location, " · "))
		// rows written before on-site "Global" jobs stopped counting as open worldwide
		if regions, remote := extract.Worldwide(j.Regions, j.Flags&FlagRemote != 0, strings.Split(j.Location, " · ")); remote {
			j.Regions, j.Flags = regions, j.Flags|FlagRemote
		} else {
			j.Regions = regions
		}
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
		prev.Rows[key+"#"+j.ID] = j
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
	tagIndex := techIndex()

	type task struct {
		job     ats.Job
		company int
		key     string
	}
	var jobs []Job
	var todo []task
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
		if len(r.Jobs) == 0 && len(r.Rows) == 0 {
			continue
		}
		ci := len(d.Companies)
		d.Companies = append(d.Companies, r.Company.Name)
		d.Keys = append(d.Keys, r.Company.Key())
		if r.Seen > 0 {
			d.CompanySeen = append(d.CompanySeen, r.Seen)
		} else {
			d.CompanySeen = append(d.CompanySeen, today)
		}
		for _, j := range r.Rows {
			j.Company = ci
			jobs = append(jobs, j)
		}
		if r.Rows != nil {
			continue
		}
		for _, j := range r.Jobs {
			if j.Title == "" || !strings.HasPrefix(j.URL, "https://") {
				continue
			}
			todo = append(todo, task{j, ci, r.Company.Key()})
		}
	}

	// Reading a posting is a few dozen regular expressions over a long text,
	// and there are a hundred thousand of them: use every core. Each job is
	// written to its own slot, so the order stays the boards' order.
	fresh := make([]Job, len(todo))
	var wg sync.WaitGroup
	next := make(chan int)
	for w := 0; w < max(1, runtime.GOMAXPROCS(0)); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range next {
				t := todo[i]
				fresh[i] = makeJob(t.job, t.company, t.key, prev, today, tagIndex)
			}
		}()
	}
	for i := range todo {
		next <- i
	}
	close(next)
	wg.Wait()
	jobs = append(jobs, fresh...)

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
	small, yc := map[string]bool{}, map[string]bool{}
	for _, r := range results {
		small[r.Company.Key()] = r.Company.Small
		yc[r.Company.Key()] = r.Company.YC
	}
	d.CompanySmall = make([]bool, len(d.Companies))
	d.CompanyYC = make([]bool, len(d.Companies))
	for i, k := range d.Keys {
		d.CompanyYC[i] = yc[k]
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
		if d.CompanyYC[j.Company] {
			d.Stats.YC++
		}
	}
	d.Stats.Jobs = len(jobs)
	d.Stats.Companies = len(companiesWithJobs)
	return d, jobs
}

// makeJob reads one posting into a dataset row. It only reads its arguments,
// so many can run at once.
func makeJob(j ats.Job, ci int, companyKey string, prev Previous, today int, tagIndex map[string]int) Job {
	text := j.Title + "\n" + j.Description
	job := Job{
		ID: j.ID, Company: ci, Title: cleanTitle(j.Title),
		Location:  strings.Join(limit(distinct(j.Locations), 3), " · "),
		Regions:   extract.Regions(j.Locations),
		Countries: extract.JobCountries(j.Locations),
		Level:     extract.Level(j.Title, j.Employment),
		Category:  extract.Category(j.Title, j.Department),
		URL:       j.URL,
	}
	// "Global" or "All locations" on an on-site job names offices, not
	// a job anyone in the world can take
	var remote bool
	job.Regions, remote = extract.Worldwide(job.Regions, extract.Remote(j.Remote, j.Title, j.Locations), j.Locations)
	if remote {
		job.Flags |= FlagRemote
	}
	key := companyKey + "#" + j.ID
	old, read := prev.Rows[key]
	read = read && old.Flags&FlagNoDetail == 0
	switch {
	case j.NoDetail && read:
		// the text was read on an earlier run and not again today: what it
		// said then still stands
		job.Exp, job.Tags = old.Exp, append([]int{}, old.Tags...)
		job.PayMin, job.PayMax, job.Pay = old.PayMin, old.PayMax, old.Pay
		job.Flags |= old.Flags & (FlagVisaYes | FlagVisaNo | FlagFresher | FlagRemote)
		// so did what the posting page added to the list's card: its full
		// title, places, and employment type (which sets the level)
		job.Title, job.Category, job.Level = old.Title, old.Category, old.Level
		if extract.NeedsCredential(job.Level, job.Title) { // the flag may be from before this rule
			job.Flags &^= FlagFresher
		}
		if old.Location != "" {
			job.Location, job.Regions, job.Countries = old.Location, old.Regions, append([]int{}, old.Countries...)
		}
		return dated(job, j, prev.Days[key], today)
	case j.NoDetail:
		job.Flags |= FlagNoDetail
	}
	job.Exp = extract.Experience(j.Description)
	if !extract.NeedsCredential(job.Level, j.Title) && extract.Fresher(job.Level, job.Exp, j.Title+"\n"+j.Description) {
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
	tags := extract.TechTags(text)
	for _, t := range limit(tags, 16) {
		job.Tags = append(job.Tags, tagIndex[t])
	}
	if job.Tags == nil {
		job.Tags = []int{}
	}
	return dated(job, j, prev.Days[key], today)
}

// dated sets the day a job was posted: the board's date, else the day it was
// first seen here.
func dated(job Job, j ats.Job, firstSeen, today int) Job {
	switch {
	case !j.PostedAt.IsZero():
		job.PostedDay = int(j.PostedAt.Unix() / 86400)
	case firstSeen > 0:
		job.PostedDay = firstSeen
	default:
		job.PostedDay = today
	}
	if job.PostedDay > today {
		job.PostedDay = today
	}
	return job
}

// distinct drops locations already named inside an earlier one, e.g.
// "Menlo Park, CA" after "Menlo Park, CA; New York, NY", and the empty
// parts some boards leave in a location ("bengaluru, , India").
func distinct(locs []string) []string {
	var out []string
	for _, l := range locs {
		if l = tidyPlace(l); l == "" {
			continue
		}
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

// tidyPlace drops the empty parts of a comma-separated location.
func tidyPlace(l string) string {
	if !strings.Contains(l, ",") {
		return strings.TrimSpace(l)
	}
	var parts []string
	for _, p := range strings.Split(l, ",") {
		if p = strings.TrimSpace(p); p != "" {
			parts = append(parts, p)
		}
	}
	return strings.Join(parts, ", ")
}

func limit(s []string, n int) []string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// The site loads the jobs in chunks, newest first: a small one so the list
// and the filters work at once, then the rest in the background.
const (
	FirstChunk = 2000
	ChunkSize  = 10000
)

// chunkSizes is how many rows go in each chunk file for n jobs.
func chunkSizes(n int) []int {
	sizes := []int{}
	for size := FirstChunk; n > 0; size = ChunkSize {
		k := min(n, size)
		sizes = append(sizes, k)
		n -= k
	}
	return sizes
}

// writeChunks writes meta.json (the dataset without its jobs, plus the size
// of each chunk) and jobs-0.json, jobs-1.json, ... and removes chunk files
// left by a run that had more of them. meta.json goes last, so a reader never
// sees a meta that names a chunk not yet written.
func writeChunks(dir string, d *Dataset) error {
	sizes := chunkSizes(len(d.Jobs))
	// the day of each chunk's newest job: jobs are sorted newest first, so
	// the site can leave the chunks of long-open jobs until someone asks
	newest := make([]int, len(sizes))
	at := 0
	for i, n := range sizes {
		if n > 0 {
			newest[i] = rowDay(d.Jobs[at])
		}
		// the stamp ties a piece to its meta.json: a page that loads while a
		// deploy swaps the files must not mix two days (company numbers shift)
		b, err := json.Marshal(struct {
			Generated int64   `json:"generated"`
			Jobs      [][]any `json:"jobs"`
		}{d.Generated, d.Jobs[at : at+n]})
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("jobs-%d.json", i)), b, 0o644); err != nil {
			return err
		}
		at += n
	}
	old, _ := filepath.Glob(filepath.Join(dir, "jobs-*.json"))
	for _, f := range old {
		var i int
		if _, err := fmt.Sscanf(filepath.Base(f), "jobs-%d.json", &i); err == nil && i >= len(sizes) {
			if err := os.Remove(f); err != nil {
				return err
			}
		}
	}
	meta := *d
	meta.Jobs = nil
	b, err := json.Marshal(struct {
		*Dataset
		Jobs   *struct{} `json:"jobs,omitempty"` // leaves the rows out
		Chunks []int     `json:"chunks"`
		Newest []int     `json:"chunk_newest"`
	}{Dataset: &meta, Chunks: sizes, Newest: newest})
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "meta.json"), b, 0o644)
}

// rowDay is a row's posted day, whether the row was just built or read back
// from yesterday's file.
func rowDay(r []any) int {
	const postedDay = 11 // see Job.row
	if len(r) <= postedDay {
		return 0
	}
	switch v := r[postedDay].(type) {
	case int:
		return v
	case float64:
		return int(v)
	}
	return 0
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
	if err := writeChunks(filepath.Join(dir, "data"), d); err != nil {
		return err
	}
	stats, _ := json.Marshal(struct {
		Generated int64 `json:"generated"`
		Stats
	}{d.Generated, d.Stats})
	if err := os.WriteFile(filepath.Join(dir, "data", "stats.json"), stats, 0o644); err != nil {
		return err
	}
	if err := writeNow(dir, d, jobs); err != nil {
		return err
	}
	all := append(append([]Feed{}, Feeds...), MoreFeeds()...)
	if err := writePages(dir, siteURL, all, d, jobs); err != nil {
		return err
	}
	type entry struct{ File, Title, Hash string }
	var index []entry
	for _, f := range all {
		// every feed is written, even empty: a reader subscribed to a quiet
		// one must not get a 404 and give up on it; the picker offers only
		// the ones with jobs in them
		n, err := writeFeed(filepath.Join(dir, "feeds", f.File), siteURL, f, d, jobs)
		if err != nil {
			return err
		}
		if n > 0 || f.max() == 1000 {
			index = append(index, entry{f.File, f.Title, f.Hash})
		}
	}
	// the page builds its "send me new jobs" picker from this list
	b, err = json.Marshal(index)
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "feeds", "index.json"), b, 0o644)
}

// slug turns "United Kingdom" or "Customer success & support" into a file name part.
func slug(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(s) {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			b.WriteRune(r)
			dash = false
		} else if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	return strings.TrimSuffix(b.String(), "-")
}

// inCountry is the site's country filter: jobs there, and remote jobs open to
// the whole world or, when they name no country, to the country's region.
func inCountry(j Job, ci int) bool {
	for _, c := range j.Countries {
		if c == ci {
			return true
		}
	}
	if j.Flags&FlagRemote == 0 {
		return false
	}
	if j.Regions&extract.RegionAnywhere != 0 {
		return true
	}
	return len(j.Countries) == 0 && ci < len(extract.CountryRegions) && j.Regions&extract.CountryRegions[ci] != 0
}

// MoreFeeds are a feed per country (all jobs, freshers, remote), per role, and
// per role in each country, so most searches someone wants by email have one.
func MoreFeeds() []Feed {
	var out []Feed
	for ci, name := range extract.CountryNames {
		ci, name, s := ci, name, slug(name)
		h := "#region=c%3A" + strings.ReplaceAll(name, " ", "+")
		out = append(out,
			Feed{"country-" + s + ".xml", "New jobs in " + name, h, func(j Job) bool { return inCountry(j, ci) }},
			Feed{"country-" + s + "-freshers.xml", "New fresher jobs in " + name, h + "&fresher=1", func(j Job) bool { return j.Flags&FlagFresher != 0 && inCountry(j, ci) }},
			Feed{"country-" + s + "-remote.xml", "New remote jobs open to " + name, h + "&mode=remote", func(j Job) bool { return j.Flags&FlagRemote != 0 && inCountry(j, ci) }},
		)
		for cat, cn := range extract.CategoryNames {
			if cat == 0 {
				continue
			}
			cat := cat
			out = append(out, Feed{"country-" + s + "-" + slug(cn) + ".xml", "New " + cn + " jobs in " + name, h + "&cat=" + strconv.Itoa(cat),
				func(j Job) bool { return j.Category == cat && inCountry(j, ci) }})
		}
	}
	for cat, cn := range extract.CategoryNames {
		if cat == 0 {
			continue
		}
		cat := cat
		out = append(out,
			Feed{"role-" + slug(cn) + ".xml", "New " + cn + " jobs", "#cat=" + strconv.Itoa(cat), func(j Job) bool { return j.Category == cat }},
			Feed{"role-" + slug(cn) + "-remote.xml", "New remote " + cn + " jobs", "#cat=" + strconv.Itoa(cat) + "&mode=remote", func(j Job) bool { return j.Category == cat && j.Flags&FlagRemote != 0 }},
		)
	}
	return out
}

// Feed is a saved search published as RSS.
type Feed struct {
	File, Title, Hash string
	Match             func(Job) bool
}

// max is a feed's most items: the hundreds of country and role feeds stay small.
func (f Feed) max() int {
	if strings.HasPrefix(f.File, "country-") || strings.HasPrefix(f.File, "role-") {
		return 300
	}
	return 1000
}

// Feeds are the searches people subscribe to most.
var Feeds = []Feed{
	{"all.xml", "Every new job", "", func(Job) bool { return true }},
	{"remote.xml", "New remote jobs", "#remote=1", func(j Job) bool { return j.Flags&FlagRemote != 0 }},
	{"entry-level.xml", "New jobs for freshers (intern, new grad, 0-1 years)", "#fresher=1", func(j Job) bool { return j.Flags&FlagFresher != 0 }},
	{"india-freshers.xml", "New fresher jobs in India", "#region=16&fresher=1", func(j Job) bool {
		// open worldwide only counts for a job that is remote
		return j.Flags&FlagFresher != 0 && (j.Regions&extract.RegionIndia != 0 || j.Regions&extract.RegionAnywhere != 0 && j.Flags&FlagRemote != 0)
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

// writeFeed writes one feed and returns how many items it holds.
func writeFeed(path, siteURL string, f Feed, d *Dataset, jobs []Job) (int, error) {
	var r rss
	r.Version = "2.0"
	r.Channel.Title = "Fledgeboard: " + f.Title
	r.Channel.Link = siteURL + "/" + f.Hash
	r.Channel.Description = f.Title + ", straight from company careers pages. Updated daily."
	newest := int(d.Generated / 86400)
	for _, j := range jobs {
		// everything from the last two days (so a daily reader misses
		// nothing), and at least 100 items (50 in the small feeds) so quiet
		// feeds are not empty
		n, least := len(r.Channel.Items), 100
		if f.max() < 1000 {
			least = 50
		}
		if n >= f.max() || (n >= least && j.PostedDay < newest-1) {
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
		return 0, err
	}
	return len(r.Channel.Items), os.WriteFile(path, append([]byte(xml.Header), b...), 0o644)
}

// cleanTitle undoes HTML entities some boards leave in titles ("React.js,&nbsp;Angular")
// and squeezes the spaces.
func cleanTitle(t string) string {
	return strings.Join(strings.Fields(strings.ReplaceAll(html.UnescapeString(t), "\u00a0", " ")), " ")
}
