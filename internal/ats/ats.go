// Package ats reads open roles from the public job-board APIs that
// Greenhouse, Lever, Ashby, Workable and Recruitee publish for companies to
// embed their careers pages. They need no key and return only what the
// company already shows.
package ats

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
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

// ErrBoardNotFound means the board does not exist on that provider.
var ErrBoardNotFound = errors.New("job board not found")

// Client holds the HTTP client and base URLs; tests point the URLs at a fake server.
type Client struct {
	HTTP       *http.Client
	UserAgent  string
	Greenhouse string
	Lever      string
	Ashby      string
	Workable   string
	Recruitee  string // "{board}" is replaced by the board: each company has its own host

	// Retries is how often a request refused with 429 or 503 is tried again;
	// RetryWait is the pause when the server names none.
	Retries   int
	RetryWait time.Duration

	mu   sync.Mutex
	next map[string]time.Time // per host: when the next request may start
}

// hostGap spaces out requests to one host, so a crawl of thousands of small
// boards stays polite however many workers run.
const hostGap = 60 * time.Millisecond

// NewClient returns a client with production URLs.
func NewClient() *Client {
	return &Client{
		HTTP:       &http.Client{Timeout: 60 * time.Second},
		UserAgent:  "fledgeboard/1.0 (+https://github.com/arjunsinghdev/fledgeboard)",
		Greenhouse: "https://boards-api.greenhouse.io",
		Lever:      "https://api.lever.co",
		Ashby:      "https://api.ashbyhq.com",
		Workable:   "https://apply.workable.com",
		Recruitee:  "https://{board}.recruitee.com",
		Retries:    3,
		RetryWait:  5 * time.Second,
	}
}

// Supported lists the provider names Provider accepts.
var Supported = []string{"greenhouse", "lever", "ashby", "workable", "recruitee"}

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
	}
	return nil, fmt.Errorf("unknown ATS %q (supported: %s)", name, strings.Join(Supported, ", "))
}

const maxBody = 96 << 20 // one huge board cannot exhaust memory

func (c *Client) getJSON(ctx context.Context, url string, into any) error {
	for attempt := 0; ; attempt++ {
		wait, err := c.getOnce(ctx, url, into)
		if wait == 0 || attempt >= c.Retries {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
	}
}

// pace waits for this host's turn. Recruitee gives every company its own
// host, so its boards never queue behind each other.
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
	c.next[host] = at.Add(hostGap)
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

// getOnce makes one request. A non-zero wait means the server asked us to
// slow down and the request is worth trying again after that long.
func (c *Client) getOnce(ctx context.Context, url string, into any) (wait time.Duration, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", c.UserAgent)
	if err := c.pace(ctx, req.URL.Host); err != nil {
		return 0, err
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return 0, ErrBoardNotFound
	}
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		err = fmt.Errorf("GET %s: %s: %s", url, resp.Status, strings.TrimSpace(string(b)))
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
			wait = c.RetryWait
			if s, e := strconv.Atoi(resp.Header.Get("Retry-After")); e == nil && s > 0 {
				wait = time.Duration(min(s, 20)) * time.Second
			}
			if wait <= 0 {
				wait = time.Millisecond
			}
			// the whole host is asking for a pause, not just this board:
			// every worker's next request to it waits too
			c.mu.Lock()
			if until := time.Now().Add(wait); c.next[req.URL.Host].Before(until) {
				c.next[req.URL.Host] = until
			}
			c.mu.Unlock()
		}
		return wait, err
	}
	return 0, json.NewDecoder(io.LimitReader(resp.Body, maxBody)).Decode(into)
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
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02T15:04:05.999-07:00"} {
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
