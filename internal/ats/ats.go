// Package ats reads open roles from the public job-board APIs that
// Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Personio
// and Pinpoint publish for companies to embed their careers pages. They need no key and return only what the
// company already shows.
package ats

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Job is one open role, normalised across providers.
type Job struct {
	ID          string
	Title       string
	Department  string
	Locations   []string // first is the primary location
	Remote      bool     // the provider marks it remote (the text may also say so)
	Employment  string   // e.g. FullTime, Intern, Contract, as the provider says it
	URL         string
	Description string    // plain text
	PostedAt    time.Time // zero if the provider does not say
	Salary      *Salary   // structured pay, when the provider has a field for it

	// NoDetail says the description was not read: the job was already known
	// from an earlier run, or this run's allowance of detail requests ran
	// out. What a description tells (pay, visa, experience, tech) then has
	// to come from the earlier run, or wait for a later one.
	NoDetail bool
}

// Salary is a pay range as the posting states it.
type Salary struct {
	Min, Max float64
	Currency string // ISO code, e.g. USD
	Interval string // year, month, week, day or hour
}

// Provider fetches every open job on one company's board.
type Provider interface {
	Name() string
	Fetch(ctx context.Context, board string) ([]Job, error)
}

// DetailProvider is a provider whose list of jobs has no descriptions, so
// each description costs one more request. FetchNew reads the description
// only of jobs for which known says no; the rest come back with NoDetail set.
// Its plain Fetch reads every description the client's allowance permits.
type DetailProvider interface {
	Provider
	FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error)
}

// ErrBoardNotFound means the board does not exist on that provider.
var ErrBoardNotFound = errors.New("job board not found")

// ErrHostDown means a provider's site kept refusing requests (429 or 503) and is left
// alone for the rest of the run. Trying again is pointless.
var ErrHostDown = errors.New("host keeps refusing requests; left alone for this run")

// Client holds the HTTP client and base URLs; tests point the URLs at a fake server.
type Client struct {
	HTTP         *http.Client
	UserAgent    string
	Greenhouse   string
	Lever        string
	Ashby        string
	Workable     string
	Recruitee    string // "{board}" is replaced by the board: each company has its own host
	SmartRecr    string
	Personio     string // "{board}" as in Recruitee
	Pinpoint     string // "{board}" as in Recruitee
	Keka         string // "{board}" as in Recruitee
	Kula         string
	Teamtailor   string // "{board}" as in Recruitee
	Gem          string
	Recruiterbox string
	Breezy       string // "{board}" as in Recruitee
	Rippling     string
	BambooHR     string // "{board}" as in Recruitee

	// DetailCap is how many descriptions one board may have read in one run
	// on a DetailProvider, and DetailBudget how many all boards of one provider together may
	// (0: no limit; below 0: none at all). Jobs past either come back with NoDetail set and are
	// read on a later run, so a first crawl of a huge board stays bounded.
	DetailCap    int
	DetailBudget int
	spent        map[string]int // per provider: descriptions read so far

	// Retries is how often a request refused with 429 or 503 is tried again;
	// RetryWait is the pause when the server names none.
	Retries   int
	RetryWait time.Duration
	// Gap spaces out requests to one host, so a crawl of thousands of small
	// boards stays polite however many workers run.
	Gap time.Duration

	// GiveUp is how many refusals in a row, with no answer in between, make
	// a host count as down for the rest of the run (0: never). Without it a
	// provider that throttles all day would hold every one of its boards
	// through every retry, and the run would never end.
	GiveUp int
	// GiveUpAfter is how long those refusals must also have gone on. A site
	// that throttles for a minute is waited out; one refusing for longer is
	// left alone.
	GiveUpAfter time.Duration

	mu      sync.Mutex
	next    map[string]time.Time     // per host: when the next request may start
	refused map[string]int           // per site: refusals since its last answer
	since   map[string]time.Time     // per site: when those refusals began
	gap     map[string]time.Duration // per host: its own, wider gap after it throttled us
	last    map[string]string        // per site: what its latest refusal said
}

// NewClient returns a client with production URLs.
func NewClient() *Client {
	return &Client{
		HTTP:         &http.Client{Timeout: 60 * time.Second},
		UserAgent:    "fledgeboard/1.0 (+https://github.com/arjunsinghdev/fledgeboard)",
		Greenhouse:   "https://boards-api.greenhouse.io",
		Lever:        "https://api.lever.co",
		Ashby:        "https://api.ashbyhq.com",
		Workable:     "https://apply.workable.com",
		Recruitee:    "https://{board}.recruitee.com",
		SmartRecr:    "https://api.smartrecruiters.com",
		Personio:     "https://{board}.jobs.personio.de",
		Pinpoint:     "https://{board}.pinpointhq.com",
		Keka:         "https://{board}.keka.com",
		Kula:         "https://careers.kula.ai",
		Teamtailor:   "https://{board}.teamtailor.com",
		Gem:          "https://api.gem.com",
		Recruiterbox: "https://jsapi.recruiterbox.com",
		Breezy:       "https://{board}.breezy.hr",
		Rippling:     "https://api.rippling.com",
		BambooHR:     "https://{board}.bamboohr.com",
		DetailCap:    2000,
		Retries:      4,
		RetryWait:    5 * time.Second,
		Gap:          100 * time.Millisecond,
		GiveUp:       40,
		GiveUpAfter:  5 * time.Minute,
	}
}

// Supported lists the provider names Provider accepts.
var Supported = []string{"greenhouse", "lever", "ashby", "workable", "recruitee", "smartrecruiters", "personio", "pinpoint",
	"keka", "kula", "teamtailor", "gem", "recruiterbox", "breezy", "rippling", "bamboohr"}

// Provider returns the provider with that name.
func (c *Client) Provider(name string) (Provider, error) {
	switch strings.ToLower(name) {
	case "greenhouse":
		return greenhouse{c}, nil
	case "lever":
		return lever{c}, nil
	case "ashby":
		return ashby{c}, nil
	case "workable":
		return workable{c}, nil
	case "recruitee":
		return recruitee{c}, nil
	case "smartrecruiters":
		return smartRecruiters{c}, nil
	case "personio":
		return personio{c}, nil
	case "pinpoint":
		return pinpoint{c}, nil
	case "keka":
		return keka{c}, nil
	case "kula":
		return kula{c}, nil
	case "teamtailor":
		return teamtailor{c}, nil
	case "gem":
		return gem{c}, nil
	case "recruiterbox":
		return recruiterbox{c}, nil
	case "breezy":
		return breezy{c}, nil
	case "rippling":
		return rippling{c}, nil
	case "bamboohr":
		return bambooHR{c}, nil
	}
	return nil, fmt.Errorf("unknown ATS %q (supported: %s)", name, strings.Join(Supported, ", "))
}

const maxBody = 96 << 20 // one huge board cannot exhaust memory

func (c *Client) getJSON(ctx context.Context, url string, into any) error {
	return c.get(ctx, url, "application/json", func(r io.Reader) error { return json.NewDecoder(r).Decode(into) })
}

func (c *Client) getXML(ctx context.Context, url string, into any) error {
	return c.get(ctx, url, "application/xml, text/xml", func(r io.Reader) error { return xml.NewDecoder(r).Decode(into) })
}

// getText reads a page as text: a careers page whose data sits in its HTML.
func (c *Client) getText(ctx context.Context, url string) (string, error) {
	var b []byte
	err := c.get(ctx, url, "text/html, */*", func(r io.Reader) (e error) { b, e = io.ReadAll(r); return })
	return string(b), err
}

// spend takes one description request from a provider's allowance for this
// run and says whether there was one left.
func (c *Client) spend(provider string) bool {
	if c.DetailBudget < 0 {
		return false
	}
	if c.DetailBudget == 0 {
		return true
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.spent == nil {
		c.spent = map[string]int{}
	}
	c.spent[provider]++
	return c.spent[provider] <= c.DetailBudget
}

// readDetails reads the description of each job not known yet, a few at a
// time, within the board's cap and the provider's allowance for the run.
// read fills in job i; a job it fails on stays listed and is read on a later run.
func (c *Client) readDetails(ctx context.Context, provider string, jobs []Job, known func(id string) bool, parallel int, read func(i int) error) error {
	var todo []int
	for i := range jobs {
		if !jobs[i].NoDetail || known != nil && known(jobs[i].ID) {
			continue
		}
		if c.DetailCap > 0 && len(todo) >= c.DetailCap {
			break
		}
		todo = append(todo, i)
	}
	var wg sync.WaitGroup
	next := make(chan int)
	for w := 0; w < min(parallel, len(todo)); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range next {
				if ctx.Err() != nil || !c.spend(provider) {
					continue
				}
				if err := read(i); err == nil {
					jobs[i].NoDetail = false
				}
			}
		}()
	}
	for _, i := range todo {
		next <- i
	}
	close(next)
	wg.Wait()
	return ctx.Err()
}

func (c *Client) get(ctx context.Context, url, accept string, decode func(io.Reader) error) error {
	for attempt := 0; ; attempt++ {
		wait, err := c.getOnce(ctx, url, accept, decode)
		if wait == 0 || attempt >= c.Retries || errors.Is(err, ErrHostDown) {
			return err
		}
		wait <<= min(attempt, 4) // still throttled: wait longer each time
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
	}
}

// pace waits for this host's turn.
func (c *Client) pace(ctx context.Context, host string) error {
	c.mu.Lock()
	if c.next == nil {
		c.next = map[string]time.Time{}
	}
	now := time.Now()
	at := c.next[host]
	if at.Before(now) {
		at = now
	}
	gap := c.Gap
	if g := c.gap[host]; g > gap {
		gap = g
	}
	c.next[host] = at.Add(gap)
	c.mu.Unlock()
	if d := at.Sub(now); d > 0 {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(d):
		}
	}
	return nil
}

// down reports whether a site has refused so often in a row that it is left
// alone for the rest of the run.
func (c *Client) down(site string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.GiveUp > 0 && c.refused[site] >= c.GiveUp && time.Since(c.since[site]) >= c.GiveUpAfter
}

// why is what a site that is down last answered, for the log.
func (c *Client) why(site string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.last[site] == "" {
		return ""
	}
	return " (last answer: " + c.last[site] + ")"
}

// site is the part of a host name its boards share: "acme.recruitee.com" and
// "initech.recruitee.com" are one provider that throttles as one, though each
// board is paced as its own host.
func site(host string) string {
	parts := strings.Split(host, ".")
	if n := len(parts); n > 2 && net.ParseIP(host) == nil {
		return strings.Join(parts[n-2:], ".")
	}
	return host
}

// answered records whether a site gave a real answer, for down.
func (c *Client) answered(site string, ok bool, what string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.refused == nil {
		c.refused, c.since, c.last = map[string]int{}, map[string]time.Time{}, map[string]string{}
	}
	if ok {
		c.refused[site] = 0
		return
	}
	if c.refused[site] == 0 {
		c.since[site] = time.Now()
	}
	c.refused[site]++
	c.last[site] = what
}

// getOnce makes one request. A non-zero wait means the server asked us to
// slow down and the request is worth trying again after that long.
func (c *Client) getOnce(ctx context.Context, url, accept string, decode func(io.Reader) error) (wait time.Duration, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", c.UserAgent)
	// one provider's boards share its servers, whatever their host names:
	// they take turns as one host ("acme.bamboohr.com", "initech.bamboohr.com")
	site := site(req.URL.Hostname())
	host := site
	if c.down(site) {
		return 0, fmt.Errorf("GET %s: %w%s", url, ErrHostDown, c.why(site))
	}
	if err := c.pace(ctx, host); err != nil {
		return 0, err
	}
	if c.down(site) { // it went down while this request waited its turn
		return 0, fmt.Errorf("GET %s: %w%s", url, ErrHostDown, c.why(site))
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		if ctx.Err() == nil {
			c.answered(site, false, "no answer") // a site that is down often just hangs
		}
		return 0, err
	}
	defer resp.Body.Close()
	throttled := resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable
	// only a real answer (the board, or "no such board") shows the site is
	// up: a run of 500s or 502s is an outage as much as a run of 429s
	c.answered(site, resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNotFound, resp.Status)
	if resp.StatusCode == http.StatusNotFound {
		return 0, ErrBoardNotFound
	}
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		err = fmt.Errorf("GET %s: %s: %s", url, resp.Status, strings.TrimSpace(string(b)))
		if throttled {
			wait = c.RetryWait
			if s, e := strconv.Atoi(resp.Header.Get("Retry-After")); e == nil && s > 0 {
				wait = time.Duration(min(s, 90)) * time.Second
			}
			if wait <= 0 {
				wait = time.Millisecond
			}
			// the whole host is asking for a pause, not just this board:
			// every worker's next request to it waits too, and from here on
			// requests to it are spaced twice as far apart (up to 400ms: the
			// biggest provider's boards must still fit in one run)
			c.mu.Lock()
			if until := time.Now().Add(wait); c.next[host].Before(until) {
				c.next[host] = until
			}
			if c.gap == nil {
				c.gap = map[string]time.Duration{}
			}
			if g := max(c.gap[host], c.Gap) * 2; g <= 400*time.Millisecond {
				c.gap[host] = g
			} else if c.Gap < 400*time.Millisecond {
				c.gap[host] = 400 * time.Millisecond
			}
			c.mu.Unlock()
		}
		return wait, err
	}
	return 0, decode(io.LimitReader(resp.Body, maxBody))
}

// ---------- Greenhouse ----------

type greenhouse struct{ c *Client }

func (greenhouse) Name() string { return "greenhouse" }

func (g greenhouse) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Jobs []struct {
			ID             int64  `json:"id"`
			Title          string `json:"title"`
			AbsoluteURL    string `json:"absolute_url"`
			Content        string `json:"content"`
			FirstPublished string `json:"first_published"`
			Location       struct {
				Name string `json:"name"`
			} `json:"location"`
			Offices []struct {
				Name string `json:"name"`
			} `json:"offices"`
			Departments []struct {
				Name string `json:"name"`
			} `json:"departments"`
		} `json:"jobs"`
	}
	url := fmt.Sprintf("%s/v1/boards/%s/jobs?content=true", g.c.Greenhouse, pathEscape(board))
	if err := g.c.getJSON(ctx, url, &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Jobs))
	for _, j := range out.Jobs {
		dept := ""
		if len(j.Departments) > 0 {
			dept = CleanDepartment(j.Departments[0].Name)
		}
		locs := []string{j.Location.Name}
		for _, o := range j.Offices {
			locs = append(locs, o.Name)
		}
		// not updated_at: every edit would make the job look new
		posted := parseTime(j.FirstPublished)
		jobs = append(jobs, Job{
			ID: fmt.Sprint(j.ID), Title: strings.TrimSpace(j.Title), Department: dept,
			Locations: dedupe(locs), URL: j.AbsoluteURL,
			// Greenhouse escapes the HTML once more: unescape, then strip.
			Description: HTMLToText(html.UnescapeString(j.Content)),
			PostedAt:    posted,
		})
	}
	return jobs, nil
}

// ---------- Lever ----------

type lever struct{ c *Client }

func (lever) Name() string { return "lever" }

func (l lever) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out []struct {
		ID               string `json:"id"`
		Text             string `json:"text"`
		HostedURL        string `json:"hostedUrl"`
		DescriptionPlain string `json:"descriptionPlain"`
		AdditionalPlain  string `json:"additionalPlain"`
		CreatedAt        int64  `json:"createdAt"`
		WorkplaceType    string `json:"workplaceType"`
		Categories       struct {
			Team         string   `json:"team"`
			Department   string   `json:"department"`
			Location     string   `json:"location"`
			Commitment   string   `json:"commitment"`
			AllLocations []string `json:"allLocations"`
		} `json:"categories"`
		Lists []struct {
			Text    string `json:"text"`
			Content string `json:"content"`
		} `json:"lists"`
		SalaryRange *struct {
			Min      float64 `json:"min"`
			Max      float64 `json:"max"`
			Currency string  `json:"currency"`
			Interval string  `json:"interval"`
		} `json:"salaryRange"`
	}
	url := fmt.Sprintf("%s/v0/postings/%s?mode=json", l.c.Lever, pathEscape(board))
	if err := l.c.getJSON(ctx, url, &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out))
	for _, j := range out {
		var b strings.Builder
		b.WriteString(j.DescriptionPlain)
		for _, li := range j.Lists {
			b.WriteString("\n" + li.Text + "\n" + HTMLToText(li.Content))
		}
		b.WriteString("\n" + j.AdditionalPlain)
		dept := j.Categories.Department
		if dept == "" {
			dept = j.Categories.Team
		}
		var posted time.Time
		if j.CreatedAt > 0 {
			posted = time.UnixMilli(j.CreatedAt).UTC()
		}
		job := Job{
			ID: j.ID, Title: strings.TrimSpace(j.Text), Department: CleanDepartment(dept),
			Locations:   dedupe(append([]string{j.Categories.Location}, j.Categories.AllLocations...)),
			Remote:      strings.EqualFold(j.WorkplaceType, "remote"),
			Employment:  j.Categories.Commitment,
			URL:         j.HostedURL,
			Description: strings.TrimSpace(b.String()), PostedAt: posted,
		}
		if s := j.SalaryRange; s != nil && s.Max > 0 {
			job.Salary = &Salary{Min: s.Min, Max: s.Max, Currency: strings.ToUpper(s.Currency), Interval: leverInterval(s.Interval)}
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}

func leverInterval(s string) string {
	switch {
	case strings.Contains(s, "hour"):
		return "hour"
	case strings.Contains(s, "day"):
		return "day"
	case strings.Contains(s, "week"):
		return "week"
	case strings.Contains(s, "month"):
		return "month"
	}
	return "year"
}

// ---------- Ashby ----------

type ashby struct{ c *Client }

func (ashby) Name() string { return "ashby" }

func (a ashby) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Jobs []struct {
			ID                 string `json:"id"`
			Title              string `json:"title"`
			Department         string `json:"department"`
			Team               string `json:"team"`
			Location           string `json:"location"`
			SecondaryLocations []struct {
				Location string `json:"location"`
			} `json:"secondaryLocations"`
			IsRemote         bool   `json:"isRemote"`
			WorkplaceType    string `json:"workplaceType"`
			EmploymentType   string `json:"employmentType"`
			JobURL           string `json:"jobUrl"`
			DescriptionPlain string `json:"descriptionPlain"`
			PublishedAt      string `json:"publishedAt"`
			IsListed         *bool  `json:"isListed"`
			Compensation     *struct {
				SummaryComponents []struct {
					CompensationType string   `json:"compensationType"`
					Interval         string   `json:"interval"`
					CurrencyCode     string   `json:"currencyCode"`
					MinValue         *float64 `json:"minValue"`
					MaxValue         *float64 `json:"maxValue"`
				} `json:"summaryComponents"`
			} `json:"compensation"`
		} `json:"jobs"`
	}
	url := fmt.Sprintf("%s/posting-api/job-board/%s?includeCompensation=true", a.c.Ashby, pathEscape(board))
	if err := a.c.getJSON(ctx, url, &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Jobs))
	for _, j := range out.Jobs {
		if j.IsListed != nil && !*j.IsListed {
			continue
		}
		dept := j.Department
		if dept == "" {
			dept = j.Team
		}
		locs := []string{j.Location}
		for _, l := range j.SecondaryLocations {
			locs = append(locs, l.Location)
		}
		job := Job{
			ID: j.ID, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(dept),
			Locations:   dedupe(locs),
			Remote:      j.IsRemote || strings.EqualFold(j.WorkplaceType, "remote"),
			Employment:  j.EmploymentType,
			URL:         j.JobURL,
			Description: j.DescriptionPlain, PostedAt: parseTime(j.PublishedAt),
		}
		if j.Compensation != nil {
			for _, c := range j.Compensation.SummaryComponents {
				if c.CompensationType == "Salary" && c.MaxValue != nil && *c.MaxValue > 0 {
					s := &Salary{Max: *c.MaxValue, Currency: c.CurrencyCode, Interval: ashbyInterval(c.Interval)}
					if c.MinValue != nil {
						s.Min = *c.MinValue
					}
					job.Salary = s
					break
				}
			}
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}

func ashbyInterval(s string) string {
	s = strings.ToUpper(s)
	switch {
	case strings.Contains(s, "HOUR"):
		return "hour"
	case strings.Contains(s, "DAY"):
		return "day"
	case strings.Contains(s, "WEEK"):
		return "week"
	case strings.Contains(s, "MONTH"):
		return "month"
	}
	return "year"
}

// ---------- Workable ----------

type workable struct{ c *Client }

func (workable) Name() string { return "workable" }

func (w workable) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Jobs []struct {
			Title          string `json:"title"`
			Shortcode      string `json:"shortcode"`
			EmploymentType string `json:"employment_type"`
			Telecommuting  bool   `json:"telecommuting"`
			Department     string `json:"department"`
			Function       string `json:"function"`
			URL            string `json:"url"`
			PublishedOn    string `json:"published_on"`
			Country        string `json:"country"`
			City           string `json:"city"`
			State          string `json:"state"`
			Locations      []struct {
				Country string `json:"country"`
				City    string `json:"city"`
				Region  string `json:"region"`
				Hidden  bool   `json:"hidden"`
			} `json:"locations"`
			Description string `json:"description"`
		} `json:"jobs"`
	}
	url := fmt.Sprintf("%s/api/v1/widget/accounts/%s?details=true", w.c.Workable, pathEscape(board))
	if err := w.c.getJSON(ctx, url, &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Jobs))
	for _, j := range out.Jobs {
		locs := []string{place(j.City, j.State, j.Country)}
		for _, l := range j.Locations {
			if !l.Hidden {
				locs = append(locs, place(l.City, l.Region, l.Country))
			}
		}
		dept := j.Department
		if dept == "" {
			dept = j.Function
		}
		jobs = append(jobs, Job{
			ID: j.Shortcode, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(dept),
			Locations: dedupe(locs), Remote: j.Telecommuting, Employment: j.EmploymentType,
			URL: j.URL, Description: HTMLToText(j.Description), PostedAt: parseDay(j.PublishedOn),
		})
	}
	return jobs, nil
}

// ---------- Recruitee ----------

type recruitee struct{ c *Client }

func (recruitee) Name() string { return "recruitee" }

func (r recruitee) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Offers []struct {
			ID             int64  `json:"id"`
			Title          string `json:"title"`
			Status         string `json:"status"`
			Department     string `json:"department"`
			Location       string `json:"location"`
			Remote         bool   `json:"remote"`
			EmploymentType string `json:"employment_type_code"`
			CareersURL     string `json:"careers_url"`
			Description    string `json:"description"`
			Requirements   string `json:"requirements"`
			PublishedAt    string `json:"published_at"`
			Locations      []struct {
				City    string `json:"city"`
				State   string `json:"state"`
				Country string `json:"country"`
			} `json:"locations"`
			Salary *struct {
				Min      any    `json:"min"` // a number, a numeric string or null
				Max      any    `json:"max"`
				Period   string `json:"period"`
				Currency string `json:"currency"`
			} `json:"salary"`
		} `json:"offers"`
	}
	// the board is part of the host name, which a "." or "_" cannot be in
	if strings.ContainsAny(board, "._") {
		return nil, ErrBoardNotFound
	}
	url := strings.ReplaceAll(r.c.Recruitee, "{board}", pathEscape(board)) + "/api/offers/"
	if err := r.c.getJSON(ctx, url, &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Offers))
	for _, j := range out.Offers {
		if j.Status != "" && j.Status != "published" {
			continue
		}
		locs := []string{j.Location}
		for _, l := range j.Locations {
			locs = append(locs, place(l.City, l.State, l.Country))
		}
		job := Job{
			ID: fmt.Sprint(j.ID), Title: strings.TrimSpace(j.Title), Department: CleanDepartment(j.Department),
			Locations: dedupe(locs), Remote: j.Remote, Employment: j.EmploymentType, URL: j.CareersURL,
			Description: strings.TrimSpace(HTMLToText(j.Description) + "\n" + HTMLToText(j.Requirements)),
			PostedAt:    parseDay(j.PublishedAt),
		}
		if s := j.Salary; s != nil {
			lo, hi := number(s.Min), number(s.Max)
			if hi > 0 && s.Currency != "" {
				job.Salary = &Salary{Min: lo, Max: hi, Currency: strings.ToUpper(s.Currency), Interval: leverInterval(strings.ToLower(s.Period))}
			}
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}

// ---------- SmartRecruiters ----------

type smartRecruiters struct{ c *Client }

func (smartRecruiters) Name() string { return "smartrecruiters" }

func (s smartRecruiters) Fetch(ctx context.Context, board string) ([]Job, error) {
	return s.FetchNew(ctx, board, nil)
}

// srPage is the most postings SmartRecruiters returns per request, and
// srMaxPages stops a board that keeps answering from looping for ever.
const (
	srPage     = 100
	srMaxPages = 400
	srParallel = 4 // descriptions of one board read at once
)

// FetchNew pages through the board's postings. The list carries no text, so
// the description of every job not known yet is read one request at a time,
// within the client's allowance. A company SmartRecruiters has never heard of
// answers like one with no openings: an empty list, not a 404.
func (s smartRecruiters) FetchNew(ctx context.Context, board string, known func(id string) bool) ([]Job, error) {
	type label struct {
		Label string `json:"label"`
	}
	var jobs []Job
	seen := map[string]bool{}
	for page := 0; page < srMaxPages; page++ {
		var out struct {
			TotalFound int `json:"totalFound"`
			Content    []struct {
				ID       string `json:"id"`
				Name     string `json:"name"`
				Released string `json:"releasedDate"`
				Location struct {
					City    string `json:"city"`
					Region  string `json:"region"`
					Country string `json:"country"`
					Remote  bool   `json:"remote"`
					Full    string `json:"fullLocation"`
				} `json:"location"`
				Department label `json:"department"`
				Function   label `json:"function"`
				Employment label `json:"typeOfEmployment"`
				Experience label `json:"experienceLevel"`
			} `json:"content"`
		}
		url := fmt.Sprintf("%s/v1/companies/%s/postings?limit=%d&offset=%d", s.c.SmartRecr, pathEscape(board), srPage, page*srPage)
		if err := s.c.getJSON(ctx, url, &out); err != nil {
			return nil, err
		}
		for _, j := range out.Content {
			if j.ID == "" || seen[j.ID] { // a posting published mid-read shifts the pages
				continue
			}
			seen[j.ID] = true
			loc := j.Location.Full
			if loc == "" {
				loc = place(j.Location.City, j.Location.Region, strings.ToUpper(j.Location.Country))
			}
			dept := j.Department.Label
			if dept == "" {
				dept = j.Function.Label
			}
			// "Internship" is an experience level here, not a kind of contract
			employment := strings.Trim(j.Employment.Label+", "+j.Experience.Label, ", ")
			jobs = append(jobs, Job{
				ID: j.ID, Title: strings.TrimSpace(j.Name), Department: CleanDepartment(dept),
				Locations: dedupe([]string{loc}), Remote: j.Location.Remote, Employment: employment,
				URL:      "https://jobs.smartrecruiters.com/" + pathEscape(board) + "/" + pathEscape(j.ID),
				PostedAt: parseTime(j.Released), NoDetail: true,
			})
		}
		if len(out.Content) == 0 || (page+1)*srPage >= out.TotalFound {
			break
		}
	}

	err := s.c.readDetails(ctx, "smartrecruiters", jobs, known, srParallel, func(i int) error {
		var out struct {
			JobAd struct {
				Sections map[string]struct {
					Text string `json:"text"`
				} `json:"sections"`
			} `json:"jobAd"`
		}
		url := fmt.Sprintf("%s/v1/companies/%s/postings/%s", s.c.SmartRecr, pathEscape(board), pathEscape(jobs[i].ID))
		if err := s.c.getJSON(ctx, url, &out); err != nil {
			return err
		}
		var text []string
		for _, k := range []string{"jobDescription", "qualifications", "additionalInformation"} {
			if t := HTMLToText(out.JobAd.Sections[k].Text); t != "" {
				text = append(text, t)
			}
		}
		jobs[i].Description = strings.Join(text, "\n")
		return nil
	})
	if err != nil {
		return nil, err
	}
	return jobs, nil
}

// ---------- Personio ----------

type personio struct{ c *Client }

func (personio) Name() string { return "personio" }

// Fetch reads the XML feed Personio publishes for each careers page.
func (p personio) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Positions []struct {
			ID         string   `xml:"id"`
			Name       string   `xml:"name"`
			Office     string   `xml:"office"`
			Offices    []string `xml:"additionalOffices>office"`
			Department string   `xml:"department"`
			Employment string   `xml:"employmentType"`
			Seniority  string   `xml:"seniority"`
			Schedule   string   `xml:"schedule"`
			CreatedAt  string   `xml:"createdAt"`
			Texts      []struct {
				Name  string `xml:"name"`
				Value string `xml:"value"`
			} `xml:"jobDescriptions>jobDescription"`
		} `xml:"position"`
	}
	// the board is part of the host name, which a "." or "_" cannot be in
	if strings.ContainsAny(board, "._") {
		return nil, ErrBoardNotFound
	}
	base := strings.ReplaceAll(p.c.Personio, "{board}", pathEscape(board))
	if err := p.c.getXML(ctx, base+"/xml", &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Positions))
	for _, j := range out.Positions {
		id := strings.TrimSpace(j.ID)
		if id == "" {
			continue
		}
		var text []string
		for _, t := range j.Texts {
			if v := HTMLToText(t.Value); v != "" {
				text = append(text, strings.TrimSpace(t.Name)+"\n"+v)
			}
		}
		// "intern", "trainee" or "working_student" is the contract; "entry-level" the seniority
		employment := strings.Trim(strings.TrimSpace(j.Employment)+", "+strings.TrimSpace(j.Seniority), ", ")
		jobs = append(jobs, Job{
			ID: id, Title: strings.TrimSpace(j.Name), Department: CleanDepartment(j.Department),
			Locations: dedupe(append([]string{j.Office}, j.Offices...)), Employment: employment,
			URL:         "https://" + pathEscape(board) + ".jobs.personio.de/job/" + pathEscape(id),
			Description: strings.Join(text, "\n"), PostedAt: parseTime(strings.TrimSpace(j.CreatedAt)),
		})
	}
	return jobs, nil
}

// ---------- Pinpoint ----------

type pinpoint struct{ c *Client }

func (pinpoint) Name() string { return "pinpoint" }

func (p pinpoint) Fetch(ctx context.Context, board string) ([]Job, error) {
	var out struct {
		Data []struct {
			ID           string `json:"id"`
			Title        string `json:"title"`
			URL          string `json:"url"`
			Description  string `json:"description"`
			Duties       string `json:"key_responsibilities"`
			Skills       string `json:"skills_knowledge_expertise"`
			Benefits     string `json:"benefits"`
			Employment   string `json:"employment_type_text"`
			Workplace    string `json:"workplace_type"`
			PayMin       any    `json:"compensation_minimum"`
			PayMax       any    `json:"compensation_maximum"`
			PayCurrency  string `json:"compensation_currency"`
			PayFrequency string `json:"compensation_frequency"`
			PayVisible   bool   `json:"compensation_visible"`
			Job          struct {
				Department struct {
					Name string `json:"name"`
				} `json:"department"`
			} `json:"job"`
			Location struct {
				Name     string `json:"name"`
				City     string `json:"city"`
				Province string `json:"province"`
			} `json:"location"`
		} `json:"data"`
	}
	if strings.ContainsAny(board, "._") {
		return nil, ErrBoardNotFound
	}
	base := strings.ReplaceAll(p.c.Pinpoint, "{board}", pathEscape(board))
	if err := p.c.getJSON(ctx, base+"/postings.json", &out); err != nil {
		return nil, err
	}
	jobs := make([]Job, 0, len(out.Data))
	for _, j := range out.Data {
		if j.ID == "" {
			continue
		}
		var text []string
		for _, t := range []string{j.Description, j.Duties, j.Skills, j.Benefits} {
			if v := HTMLToText(t); v != "" {
				text = append(text, v)
			}
		}
		// an office's name ("Acme - Flint") is the fallback, not a place
		loc := place(j.Location.City, j.Location.Province)
		if loc == "" {
			loc = j.Location.Name
		}
		job := Job{
			ID: j.ID, Title: strings.TrimSpace(j.Title), Department: CleanDepartment(j.Job.Department.Name),
			Locations: dedupe([]string{loc}), Remote: strings.EqualFold(j.Workplace, "remote"), Employment: j.Employment,
			URL: j.URL, Description: strings.Join(text, "\n"),
		}
		if lo, hi := number(j.PayMin), max(number(j.PayMin), number(j.PayMax)); j.PayVisible && j.PayCurrency != "" && hi > 0 {
			job.Salary = &Salary{Min: lo, Max: hi, Currency: strings.ToUpper(j.PayCurrency), Interval: strings.ToLower(j.PayFrequency)}
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}

func number(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case string:
		f, _ := strconv.ParseFloat(strings.TrimSpace(n), 64)
		return f
	}
	return 0
}

// place joins the parts of a location that are set: "Paris, Île-de-France, France".
func place(parts ...string) string {
	var out []string
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, ", ")
}

// parseDay reads the dates Workable ("2026-05-29") and Recruitee
// ("2026-12-15 10:26:39 UTC") use.
func parseDay(s string) time.Time {
	for _, layout := range []string{"2006-01-02 15:04:05 MST", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC()
		}
	}
	return parseTime(s)
}

// ---------- detection ----------

// Probed lists the providers Detect asks about a guessed board name. Workable
// is left out because it throttles clients that ask for boards that do not
// exist, and Recruitee because its short names mostly belong to a namesake
// (clay.recruitee.com is a hotel group, not the software company). A board on
// either has to be named: "workable:acme" in a candidates file.
var Probed = []string{"greenhouse", "lever", "ashby"}

// Detect finds which provider hosts a board. Companies that switched ATS
// often leave an old, nearly empty board behind, so every provider in Probed
// is asked and the board with the most jobs wins. It returns the jobs it read too.
func (c *Client) Detect(ctx context.Context, board string) (string, []Job, error) {
	return c.DetectOn(ctx, Probed, board)
}

// DetectOn is Detect over the providers named.
func (c *Client) DetectOn(ctx context.Context, providers []string, board string) (string, []Job, error) {
	type hit struct {
		jobs []Job
		err  error
	}
	hits := make([]hit, len(providers))
	var wg sync.WaitGroup
	for i, name := range providers {
		wg.Add(1)
		go func(i int, name string) {
			defer wg.Done()
			p, err := c.Provider(name)
			if err != nil {
				hits[i] = hit{nil, err}
				return
			}
			jobs, err := p.Fetch(ctx, board)
			hits[i] = hit{jobs, err}
		}(i, name)
	}
	wg.Wait()
	best := -1
	var lastErr error
	for i, h := range hits {
		if h.err != nil {
			if !errors.Is(h.err, ErrBoardNotFound) {
				lastErr = h.err
			}
			continue
		}
		if best < 0 || len(h.jobs) > len(hits[best].jobs) {
			best = i
		}
	}
	if best >= 0 {
		return providers[best], hits[best].jobs, nil
	}
	if lastErr != nil {
		return "", nil, lastErr
	}
	return "", nil, ErrBoardNotFound
}

// ---------- helpers ----------

var (
	reBlock    = regexp.MustCompile(`(?i)<\s*(br|/p|/div|/li|/h[1-6]|li)[^>]*>`)
	reTag      = regexp.MustCompile(`<[^>]*>`)
	reSpace    = regexp.MustCompile(`[ \t\x{00a0}]+`)
	reLines    = regexp.MustCompile(`\n\s*\n+`)
	reDeptCode = regexp.MustCompile(`^\s*\d{2,}\s*[-:]?\s+`)
	reBoard    = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$`)
)

// ValidBoard reports whether s is a plausible board slug.
func ValidBoard(s string) bool { return reBoard.MatchString(s) && !strings.Contains(s, "..") }

// CleanDepartment drops cost-centre codes some boards prefix to departments.
func CleanDepartment(s string) string { return strings.TrimSpace(reDeptCode.ReplaceAllString(s, "")) }

// HTMLToText turns a description's HTML into readable plain text.
func HTMLToText(s string) string {
	s = reBlock.ReplaceAllString(s, "\n")
	s = reTag.ReplaceAllString(s, "")
	s = html.UnescapeString(s)
	s = reSpace.ReplaceAllString(s, " ")
	s = reLines.ReplaceAllString(s, "\n")
	return strings.TrimSpace(s)
}

func parseTime(s string) time.Time {
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02T15:04:05.999-07:00", time.RFC1123Z, time.RFC1123, "Mon, 2 Jan 2006 15:04:05 -0700", "Mon, 2 Jan 2006 15:04:05 MST", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

func pathEscape(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' || r == '.' {
			return r
		}
		return -1
	}, s)
}

func dedupe(in []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, s := range in {
		s = strings.TrimSpace(s)
		k := strings.ToLower(s)
		if s == "" || seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, s)
	}
	return out
}
