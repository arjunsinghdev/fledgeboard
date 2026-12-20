package ats

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fake serves canned answers by path (with its query, when one is given) and counts requests.
func fakeSite(t *testing.T, pages map[string]string) (*Client, *atomic.Int64) {
	t.Helper()
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		body, ok := pages[r.URL.Path+"?"+r.URL.RawQuery]
		if !ok {
			body, ok = pages[r.URL.Path]
		}
		if !ok {
			http.NotFound(w, r)
			return
		}
		if code, rest, found := strings.Cut(body, "|"); found && len(code) == 3 {
			var n int
			fmt.Sscan(code, &n)
			w.WriteHeader(n)
			body = rest
		}
		w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Gap, c.RetryWait, c.Retries = 0, time.Millisecond, 0
	for _, base := range []*string{&c.Keka, &c.Kula, &c.Teamtailor, &c.Gem, &c.Recruiterbox, &c.Breezy, &c.Rippling, &c.BambooHR} {
		*base = srv.URL
	}
	return c, &hits
}

func fetch(t *testing.T, c *Client, name, board string) ([]Job, error) {
	t.Helper()
	p, err := c.Provider(name)
	if err != nil {
		t.Fatal(err)
	}
	return p.Fetch(context.Background(), board)
}

func TestKeka(t *testing.T) {
	const id = "8a08095f-29fa-4856-ac19-f693dcf00ad1"
	c, _ := fakeSite(t, map[string]string{
		"/careers": `<html><link rel="icon" href="/ats/documents/` + id + `/careerportal/x.png"></html>`,
		"/careers/api/embedjobs/default/active/" + id: `[
			{"id":150434,"title":" Senior AWS Engineer ","description":"<p>Build things</p>","departmentName":"Engineering","experience":"8–10 Years",
			 "publishedOn":"2026-12-17T15:10:01.47Z","skillNames":["AWS","Terraform"],
			 "jobLocations":[{"name":"Bengaluru","city":"Bengaluru","state":"Karnataka","countryName":"India"}]},
			{"id":null,"title":"no id"}]`,
	})
	jobs, err := fetch(t, c, "keka", "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("%d jobs, %v", len(jobs), err)
	}
	j := jobs[0]
	if j.ID != "150434" || j.Title != "Senior AWS Engineer" || j.Locations[0] != "Bengaluru, Karnataka, India" ||
		j.URL != "https://acme.keka.com/careers/jobdetails/150434" || j.PostedAt.IsZero() ||
		!strings.HasPrefix(j.Description, "Experience: 8-10 Years\nBuild things") || !strings.Contains(j.Description, "Skills: AWS, Terraform") {
		t.Errorf("%+v", j)
	}

	c, _ = fakeSite(t, map[string]string{"/careers": `<title>Invalid Tenant</title>`})
	if _, err := fetch(t, c, "keka", "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("an unknown tenant: %v", err)
	}
	// a redesigned page is an error, not an empty board
	c, _ = fakeSite(t, map[string]string{"/careers": `<html>Careers at Acme</html>`})
	if _, err := fetch(t, c, "keka", "acme"); !errors.Is(err, errLayout) {
		t.Errorf("a page without the portal id: %v", err)
	}
}

const kulaCard = `<div><span>Engineering</span><p class="a">%s</p><div><p>Bengaluru, Karnataka, India</p></div><p>Full time<!-- --> • On-Site</p></div><a href="/acme/%s"><span>Apply Now</span></a>`

func TestKula(t *testing.T) {
	ld := `<html><script type="application/ld+json">{"@context":"https://schema.org/","@type":"JobPosting","title":"Opto-Mechanical Engineer",
		"description":"\u003cp>Design optics\u003c/p>","datePosted":"2025-10-17T07:05:35.000Z","employmentType":"FULL_TIME",
		"jobLocation":[{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Bengaluru","addressRegion":"Karnataka","addressCountry":"IN"}}],
		"baseSalary":{"@type":"MonetaryAmount","currency":"INR","value":{"@type":"QuantitativeValue","minValue":1200000,"maxValue":1800000,"unitText":"YEAR"}}}</script></html>`
	pages := map[string]string{
		"/acme": `<html><p>Careers at Acme, powered by Kula</p>` + fmt.Sprintf(kulaCard, "Opto-Mechanical Engineer", "17611-opto-mechanical-engineer") +
			fmt.Sprintf(kulaCard, "Director &amp; GM", "25361-director") + `<a href="/acme/17611-opto-mechanical-engineer">again</a></html>`,
		"/acme/17611-opto-mechanical-engineer": ld,
		"/acme/25361-director":                 `<html>no data here</html>`,
	}
	c, hits := fakeSite(t, pages)
	jobs, err := fetch(t, c, "kula", "acme")
	if err != nil || len(jobs) != 2 || hits.Load() != 3 {
		t.Fatalf("%d jobs, %d requests, %v", len(jobs), hits.Load(), err)
	}
	a, b := jobs[0], jobs[1]
	if a.ID != "17611" || a.Title != "Opto-Mechanical Engineer" || a.NoDetail || a.Description != "Design optics" || a.PostedAt.IsZero() ||
		a.Locations[0] != "Bengaluru, Karnataka, IN" || a.Salary == nil || a.Salary.Max != 1800000 || a.Salary.Currency != "INR" || a.Salary.Interval != "year" ||
		!strings.HasSuffix(a.URL, "/acme/17611-opto-mechanical-engineer") {
		t.Errorf("read posting: %+v %+v", a, a.Salary)
	}
	// a posting whose page has no data stays listed from its card, to be read later
	if b.ID != "25361" || b.Title != "Director & GM" || !b.NoDetail || b.Locations[0] != "Bengaluru, Karnataka, India" || b.Remote {
		t.Errorf("card only: %+v", b)
	}
	// known jobs cost no request
	hits.Store(0)
	p, _ := c.Provider("kula")
	if jobs, err = p.(DetailProvider).FetchNew(context.Background(), "acme", func(string) bool { return true }); err != nil || len(jobs) != 2 || hits.Load() != 1 {
		t.Errorf("known jobs: %d jobs, %d requests, %v", len(jobs), hits.Load(), err)
	}

	// styles the page inlines between the cards are not text (a title once read ".css-1o8b4hp{outline:...")
	c, _ = fakeSite(t, map[string]string{"/acme": `<html>kula<p><style>.css-1o8b4hp{outline:2px solid transparent}</style></p>` +
		`<p>Data Analyst</p><p>Full time</p><a href="/acme/31-data-analyst">Apply Now</a></html>`, "/acme/31-data-analyst": `<html></html>`})
	if jobs, err := fetch(t, c, "kula", "acme"); err != nil || len(jobs) != 1 || jobs[0].Title != "Data Analyst" {
		t.Errorf("inline styles: %+v, %v", jobs, err)
	}

	// a redesign (openings shown, links changed) is an error, not an empty board
	c, _ = fakeSite(t, map[string]string{"/acme": `<html>kula <a href="/jobs/acme/1">Apply Now</a></html>`})
	if _, err := fetch(t, c, "kula", "acme"); !errors.Is(err, errLayout) {
		t.Errorf("changed links: %v", err)
	}
	c, _ = fakeSite(t, map[string]string{"/acme": `<html><a href="/acme/12-x">Apply Now</a></html>`})
	if _, err := fetch(t, c, "kula", "acme"); !errors.Is(err, errLayout) {
		t.Errorf("a card without a title: %v", err)
	}
	c, _ = fakeSite(t, map[string]string{"/acme": `<html>Careers, powered by Kula. No openings.</html>`})
	if jobs, err := fetch(t, c, "kula", "acme"); err != nil || len(jobs) != 0 {
		t.Errorf("no openings: %d jobs, %v", len(jobs), err)
	}
	if _, err := fetch(t, c, "kula", "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("an unknown board: %v", err)
	}
}

func ttItem(id string) string {
	return `<item><title>Engineer ` + id + `</title><description>&lt;p&gt;Hello&lt;/p&gt;</description><pubDate>Wed, 09 Dec 2026 13:43:37 +0100</pubDate>
		<link>https://careers.acme.se/jobs/` + id + `</link><remoteStatus>fully</remoteStatus><guid>` + id + `</guid>
		<tt:locations><tt:location><tt:name>HQ</tt:name><tt:city>Stockholm</tt:city><tt:country>Sweden</tt:country></tt:location></tt:locations>
		<tt:department>Tech</tt:department></item>`
}

func TestTeamtailor(t *testing.T) {
	rss := func(items string) string {
		return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:tt="https://teamtailor.com/locations"><channel><title>Acme</title>` + items + `</channel></rss>`
	}
	var first, second string
	for i := 0; i < ttPage; i++ {
		first += ttItem(fmt.Sprint("a", i))
	}
	for i := 0; i < ttPage; i++ {
		second += ttItem(fmt.Sprint("b", i))
	}
	c, hits := fakeSite(t, map[string]string{
		"/jobs.rss":            rss(first),
		"/jobs.rss?offset=50":  rss(second),
		"/jobs.rss?offset=100": rss(second), // a feed that repeats its last page
	})
	jobs, err := fetch(t, c, "teamtailor", "acme")
	if err != nil || len(jobs) != 2*ttPage || hits.Load() != 3 {
		t.Fatalf("%d jobs, %d requests, %v", len(jobs), hits.Load(), err)
	}
	// a short feed is the whole board: one request
	c, hits = fakeSite(t, map[string]string{"/jobs.rss": rss(ttItem("a") + ttItem("b"))})
	if jobs, err = fetch(t, c, "teamtailor", "acme"); err != nil || len(jobs) != 2 || hits.Load() != 1 {
		t.Fatalf("short feed: %d jobs, %d requests, %v", len(jobs), hits.Load(), err)
	}
	j := jobs[0]
	if j.ID != "a" || j.Title != "Engineer a" || j.Description != "Hello" || !j.Remote || j.Locations[0] != "Stockholm, Sweden" ||
		j.Department != "Tech" || j.URL != "https://careers.acme.se/jobs/a" || j.PostedAt.IsZero() {
		t.Errorf("%+v", j)
	}
	// a feed whose items all lost their guid changed shape: keep yesterday's rows
	c, _ = fakeSite(t, map[string]string{"/jobs.rss": rss(strings.ReplaceAll(ttItem("a"), "<guid>a</guid>", ""))})
	if _, err := fetch(t, c, "teamtailor", "acme"); !errors.Is(err, errLayout) {
		t.Errorf("items without ids: %v", err)
	}
	c, _ = fakeSite(t, map[string]string{"/job_board/v0/acme/job_posts/": `[{"uuid":"p1","title":"Engineer"}]`})
	if _, err := fetch(t, c, "gem", "acme"); !errors.Is(err, errLayout) {
		t.Errorf("gem items without ids: %v", err)
	}
	// an API that ignores the offset stops after one repeated page
	c, hits = fakeSite(t, map[string]string{
		"/v1/openings?client_name=acme&limit=100&offset=0":   `{"meta":{"total":500},"objects":[{"id":"a","title":"X","location":{}}]}`,
		"/v1/openings?client_name=acme&limit=100&offset=100": `{"meta":{"total":500},"objects":[{"id":"a","title":"X","location":{}}]}`,
	})
	if jobs, err := fetch(t, c, "recruiterbox", "acme"); err != nil || len(jobs) != 1 || hits.Load() != 2 {
		t.Errorf("repeated page: %d jobs, %d requests, %v", len(jobs), hits.Load(), err)
	}
	c, _ = fakeSite(t, map[string]string{"/jobs.rss": `<html>Welcome</html>`})
	if _, err := fetch(t, c, "teamtailor", "acme"); err == nil {
		t.Error("a page that is not a feed must be an error")
	}
	if _, err := fetch(t, c, "teamtailor", "a.b"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("a board that cannot be a host name: %v", err)
	}
}

func TestGemAndRecruiterbox(t *testing.T) {
	c, _ := fakeSite(t, map[string]string{
		"/job_board/v0/acme/job_posts/": `[{"id":"p1","title":"Engineer","content":"<p>Do it</p>","absolute_url":"https://jobs.gem.com/acme/p1",
			"first_published_at":"2025-07-09T19:17:02.814Z","employment_type":"full_time","location_type":"remote","location":{"name":""},
			"offices":[{"name":"San Francisco"}],"departments":[{"name":"Product"}]},{"title":"no id"}]`,
		"/v1/openings?client_name=acme&limit=100&offset=0": `{"meta":{"total":101},"objects":[{"id":"a","title":"Marketer","description":"<b>Sell</b>",
			"hosted_url":"https://acme.hire.trakstar.com/jobs/a/","allows_remote":true,"position_type":"full_time","team":"Growth",
			"location":{"city":"Bengaluru","state":"","country":"India"}}]}`,
		"/v1/openings?client_name=acme&limit=100&offset=100": `{"meta":{"total":101},"objects":[{"id":"b","title":"Analyst","location":{}}]}`,
		"/v1/openings?client_name=nobody&limit=100&offset=0": `400|{"client_name": "Invalid client name"}`,
	})
	jobs, err := fetch(t, c, "gem", "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("gem: %d jobs, %v", len(jobs), err)
	}
	if j := jobs[0]; j.ID != "p1" || !j.Remote || j.Locations[0] != "San Francisco" || j.Description != "Do it" || j.Department != "Product" || j.PostedAt.IsZero() {
		t.Errorf("gem: %+v", j)
	}
	if _, err := fetch(t, c, "gem", "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("gem, an unknown board: %v", err)
	}
	jobs, err = fetch(t, c, "recruiterbox", "acme")
	if err != nil || len(jobs) != 2 {
		t.Fatalf("recruiterbox: %d jobs, %v", len(jobs), err)
	}
	if j := jobs[0]; j.ID != "a" || !j.Remote || j.Locations[0] != "Bengaluru, India" || j.Description != "Sell" || j.URL != "https://acme.hire.trakstar.com/jobs/a/" {
		t.Errorf("recruiterbox: %+v", j)
	}
	if _, err := fetch(t, c, "recruiterbox", "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("recruiterbox, an unknown client: %v", err)
	}
}

func TestBreezyRipplingBamboo(t *testing.T) {
	c, hits := fakeSite(t, map[string]string{
		// Breezy
		"/json": `[{"id":"e33","friendly_id":"e33-accountant","name":"Accountant","published_date":"2026-12-15T13:39:02.892Z","type":{"name":"Full-Time"},
			"department":"Finance","salary":"R30k - R40k","location":{"name":"Cape Town, ZA","city":"Cape Town","is_remote":false,"country":{"name":"South Africa"}}}]`,
		"/p/e33-accountant": `<script type="application/ld+json">{"@type":"JobPosting","title":"Accountant","description":"<p>Count</p>"}</script>`,
		// Rippling: one job in two places
		"/platform/api/ats/v1/board/acme/jobs": `[{"uuid":"u1","name":"Electrician","url":"https://ats.rippling.com/acme/jobs/u1","department":{"label":"Field"},"workLocation":{"label":"Lake Mary, FL"}},
			{"uuid":"u1","name":"Electrician","url":"https://ats.rippling.com/acme/jobs/u1","department":{"label":"Field"},"workLocation":{"label":"Remote (United States)"}}]`,
		"/platform/api/ats/v1/board/acme/jobs/u1": `{"description":{"company":"<p>We are Acme</p>","role":"<p>Wire it</p>"},"createdOn":"2026-09-29T08:28:51.948000-07:00","employmentType":{"label":"SALARIED_FT"}}`,
		// BambooHR
		"/careers/list":      `{"meta":{"totalCount":1},"result":[{"id":"28","jobOpeningName":"Senior Coach ","departmentLabel":"Coaching","employmentStatusLabel":"Full-Time","location":{"city":"Austin","state":"Texas"},"isRemote":null,"locationType":"1"}]}`,
		"/careers/28/detail": `{"result":{"jobOpening":{"description":"<p>Coach people</p>","compensation":"$110,000-$130,000","datePosted":"2024-11-20","location":{"city":"Austin","state":"Texas","addressCountry":"United States"}}}}`,
	})
	jobs, err := fetch(t, c, "breezy", "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("breezy: %d jobs, %v", len(jobs), err)
	}
	if j := jobs[0]; j.ID != "e33" || j.NoDetail || j.Description != "Count\nSalary: R30k - R40k" || j.Locations[0] != "Cape Town, South Africa" ||
		j.URL != "https://acme.breezy.hr/p/e33-accountant" || j.PostedAt.IsZero() {
		t.Errorf("breezy: %+v", j)
	}
	jobs, err = fetch(t, c, "rippling", "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("rippling: %d jobs, %v", len(jobs), err)
	}
	if j := jobs[0]; j.ID != "u1" || len(j.Locations) != 2 || !j.Remote || j.NoDetail || j.Description != "Wire it\nWe are Acme" || j.PostedAt.IsZero() {
		t.Errorf("rippling: %+v", j)
	}
	if _, err := fetch(t, c, "rippling", "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("rippling, an unknown board: %v", err)
	}
	jobs, err = fetch(t, c, "bamboohr", "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("bamboohr: %d jobs, %v", len(jobs), err)
	}
	if j := jobs[0]; j.ID != "28" || j.Title != "Senior Coach" || !j.Remote || j.NoDetail || j.Description != "Coach people\nSalary: $110,000-$130,000" ||
		j.Locations[0] != "Austin, Texas, United States" || j.URL != "https://acme.bamboohr.com/careers/28" || j.PostedAt.IsZero() {
		t.Errorf("bamboohr: %+v", j)
	}

	// each provider has its own allowance of description requests for the run
	c.DetailBudget = 1
	c.spent = nil
	hits.Store(0)
	for _, name := range []string{"breezy", "breezy", "rippling", "bamboohr"} {
		if _, err := fetch(t, c, name, "acme"); err != nil {
			t.Fatal(err)
		}
	}
	if hits.Load() != 4+3 { // four lists, and one description each for the three providers
		t.Errorf("per-provider allowance: %d requests, want 7", hits.Load())
	}
}

func TestParseTimeRSS(t *testing.T) {
	for _, s := range []string{"Wed, 09 Dec 2026 13:43:37 +0100", "Wed, 9 Dec 2026 13:43:37 +0100", "Wed, 9 Dec 2026 13:43:37 GMT"} {
		if got := parseTime(s); got.Day() != 9 || got.Year() != 2026 {
			t.Errorf("%q: %v", s, got)
		}
	}
}
