package ats

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"
)

func fake(t *testing.T) *Client {
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/boards/acme/jobs", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"jobs":[{"id":7,"title":" Data Engineer ","absolute_url":"https://boards.greenhouse.io/acme/jobs/7",
			"content":"&lt;p&gt;We use &lt;b&gt;Spark&lt;/b&gt;&lt;/p&gt;","first_published":"2026-12-01T10:00:00-05:00",
			"location":{"name":"New York"},"offices":[{"name":"New York"},{"name":"London"}],"departments":[{"name":"1200 Data"}]}]}`))
	})
	mux.HandleFunc("/v0/postings/acme", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"id":"l1","text":"Designer","hostedUrl":"https://jobs.lever.co/acme/l1","createdAt":1765000000000,
			"workplaceType":"remote","categories":{"location":"Remote","commitment":"Intern","allLocations":["Remote","Toronto"]},
			"salaryRange":{"min":30,"max":40,"currency":"usd","interval":"per-hour-wage"}}]`))
	})
	mux.HandleFunc("/posting-api/job-board/acme", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("includeCompensation") != "true" {
			t.Error("compensation not requested")
		}
		w.Write([]byte(`{"jobs":[{"id":"a1","title":"PM","location":"SF","isRemote":false,"jobUrl":"https://jobs.ashbyhq.com/acme/a1",
			"publishedAt":"2026-12-10T00:00:00.000+00:00","compensation":{"summaryComponents":[
			{"compensationType":"EquityPercentage","minValue":0.1,"maxValue":0.2},
			{"compensationType":"Salary","interval":"1 YEAR","currencyCode":"USD","minValue":150000,"maxValue":180000}]}},
			{"id":"a2","title":"Hidden","isListed":false}]}`))
	})
	mux.HandleFunc("/api/v1/widget/accounts/acme", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("details") != "true" {
			t.Error("descriptions not requested")
		}
		w.Write([]byte(`{"name":"Acme","jobs":[{"title":" ML Engineer ","shortcode":"81B46579FE","employment_type":"Full-time",
			"telecommuting":true,"department":"","function":"Engineering","url":"https://apply.workable.com/j/81B46579FE",
			"published_on":"2026-05-29","country":"France","city":"Paris","state":"Île-de-France",
			"locations":[{"country":"France","city":"Paris","region":"Île-de-France","hidden":false},
			{"country":"Spain","city":"Madrid","region":"","hidden":false},{"country":"Peru","city":"Lima","hidden":true}],
			"description":"<p>We use <b>PyTorch</b></p>"}]}`))
	})
	mux.HandleFunc("/recruitee/acme/api/offers/", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"offers":[{"id":2867588,"title":"Branch Manager","status":"published","department":"Operations",
			"location":"Paris, France","remote":false,"employment_type_code":"fulltime_permanent",
			"careers_url":"https://careers.acme.com/o/branch-manager","description":"<p>Lead the branch</p>",
			"requirements":"<ul><li>5 years</li></ul>","published_at":"2026-12-15 10:26:39 UTC",
			"locations":[{"city":"Paris","state":"","country":"France"},{"city":"Lyon","state":"","country":"France"}],
			"salary":{"min":"50000","max":70000,"period":"year","currency":"eur"}},
			{"id":2,"title":"No pay","status":"published","careers_url":"https://careers.acme.com/o/no-pay",
			"salary":{"min":null,"max":null,"period":null,"currency":null}},
			{"id":3,"title":"Closed","status":"archived"}]}`))
	})
	slow := 0
	mux.HandleFunc("/v1/boards/busy/jobs", func(w http.ResponseWriter, r *http.Request) {
		if slow++; slow < 3 {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Write([]byte(`{"jobs":[{"id":1,"title":"Late","absolute_url":"https://boards.greenhouse.io/busy/jobs/1"}]}`))
	})
	mux.HandleFunc("/v1/boards/down/jobs", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Greenhouse, c.Lever, c.Ashby, c.Workable = srv.URL, srv.URL, srv.URL, srv.URL
	c.Recruitee = srv.URL + "/recruitee/{board}"
	c.SmartRecr, c.Personio, c.Pinpoint = srv.URL, srv.URL+"/personio/{board}", srv.URL+"/pinpoint/{board}"
	c.RetryWait = time.Millisecond
	return c
}

func TestProviders(t *testing.T) {
	c := fake(t)
	ctx := context.Background()

	gh, _ := c.Provider("greenhouse")
	jobs, err := gh.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	if j := jobs[0]; j.Title != "Data Engineer" || j.Description != "We use Spark" || j.Department != "Data" ||
		len(j.Locations) != 2 || j.PostedAt.IsZero() {
		t.Errorf("greenhouse: %+v", j)
	}

	lv, _ := c.Provider("lever")
	jobs, err = lv.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	if j := jobs[0]; !j.Remote || j.Employment != "Intern" || j.Salary == nil || j.Salary.Interval != "hour" || j.Salary.Currency != "USD" || len(j.Locations) != 2 {
		t.Errorf("lever: %+v %+v", j, j.Salary)
	}

	ab, _ := c.Provider("ashby")
	jobs, err = ab.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("unlisted jobs must be skipped: %v %v", jobs, err)
	}
	if s := jobs[0].Salary; s == nil || s.Min != 150000 || s.Max != 180000 || s.Interval != "year" {
		t.Errorf("ashby salary: %+v", s)
	}

	wk, _ := c.Provider("workable")
	jobs, err = wk.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	if j := jobs[0]; j.ID != "81B46579FE" || j.Title != "ML Engineer" || !j.Remote || j.Department != "Engineering" ||
		j.Description != "We use PyTorch" || j.PostedAt.Format("2006-01-02") != "2026-05-29" ||
		len(j.Locations) != 2 || j.Locations[0] != "Paris, Île-de-France, France" || j.Locations[1] != "Madrid, Spain" {
		t.Errorf("workable: %+v", j)
	}

	rc, _ := c.Provider("recruitee")
	jobs, err = rc.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 2 {
		t.Fatalf("closed offers must be skipped: %v %v", jobs, err)
	}
	if j := jobs[0]; j.ID != "2867588" || j.URL != "https://careers.acme.com/o/branch-manager" || j.Remote ||
		j.Description != "Lead the branch\n5 years" || j.PostedAt.Format("2006-01-02 15:04") != "2026-12-15 10:26" ||
		len(j.Locations) != 2 || j.Salary == nil || j.Salary.Min != 50000 || j.Salary.Max != 70000 || j.Salary.Currency != "EUR" || j.Salary.Interval != "year" {
		t.Errorf("recruitee: %+v %+v", j, j.Salary)
	}
	if jobs[1].Salary != nil {
		t.Errorf("recruitee: null salary read as %+v", jobs[1].Salary)
	}
	for _, p := range []Provider{wk, rc} {
		if _, err := p.Fetch(ctx, "nobody"); !errors.Is(err, ErrBoardNotFound) {
			t.Errorf("%s: want not found, got %v", p.Name(), err)
		}
	}

	if _, err := rc.Fetch(ctx, "a.b_c"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("recruitee: a name that cannot be a host is no board, got %v", err)
	}

	// a board that says "slow down" is tried again; one that keeps saying it fails
	if jobs, err = gh.Fetch(ctx, "busy"); err != nil || len(jobs) != 1 {
		t.Errorf("429 then 200: %v %v", jobs, err)
	}
	if _, err = gh.Fetch(ctx, "down"); err == nil || errors.Is(err, ErrBoardNotFound) {
		t.Errorf("429 every time must be an error, not a missing board: %v", err)
	}

	if _, err := gh.Fetch(ctx, "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("want not found, got %v", err)
	}
	if name, _, err := c.DetectOn(ctx, Supported, "acme"); err != nil || name != "recruitee" {
		t.Errorf("the board with the most jobs wins: %q %v", name, err)
	}
	if name, _, err := c.DetectOn(ctx, []string{"workable"}, "acme"); err != nil || name != "workable" {
		t.Errorf("detect on one provider: %q %v", name, err)
	}
	if _, _, err := c.DetectOn(ctx, []string{"workable", "lever"}, "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("detect, no board: %v", err)
	}
	name, _, err := c.Detect(ctx, "acme")
	if err != nil || name != "greenhouse" && name != "lever" && name != "ashby" {
		t.Errorf("detect: %q %v", name, err)
	}
}

func TestValidBoard(t *testing.T) {
	for _, s := range []string{"stripe", "scale-ai", "a.b_c"} {
		if !ValidBoard(s) {
			t.Error(s)
		}
	}
	for _, s := range []string{"", "../x", "a/b", "-x", "a..b"} {
		if ValidBoard(s) {
			t.Error(s)
		}
	}
}

// srFake serves a SmartRecruiters board of n postings, a page at a time, and
// counts the description requests.
func srFake(t *testing.T, n int) (*Client, *atomic.Int64) {
	var details atomic.Int64
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/companies/Big/postings", func(w http.ResponseWriter, r *http.Request) {
		off, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		if r.URL.Query().Get("limit") != "100" {
			t.Errorf("page size: %s", r.URL.RawQuery)
		}
		out := `{"totalFound":` + strconv.Itoa(n) + `,"content":[`
		for i := off; i < min(off+100, n); i++ {
			if i > off {
				out += ","
			}
			out += `{"id":"74400` + strconv.Itoa(i) + `","name":" Engineer ` + strconv.Itoa(i) + ` ","releasedDate":"2026-12-19T02:11:33.493Z",
				"location":{"city":"Pune","country":"in","remote":true,"fullLocation":"Pune, MH, India"},
				"department":{},"function":{"label":"Engineering"},"typeOfEmployment":{"label":"Full-time"},"experienceLevel":{"label":"Internship"}}`
		}
		w.Write([]byte(out + "]}"))
	})
	mux.HandleFunc("/v1/companies/Big/postings/", func(w http.ResponseWriter, r *http.Request) {
		details.Add(1)
		if r.URL.Path == "/v1/companies/Big/postings/744001" {
			w.WriteHeader(http.StatusInternalServerError) // one description cannot be read
			return
		}
		w.Write([]byte(`{"jobAd":{"sections":{"companyDescription":{"text":"<p>About us</p>"},
			"jobDescription":{"text":"<p>Write <b>Go</b></p>"},"qualifications":{"text":"<ul><li>2 years</li></ul>"},
			"additionalInformation":{"text":""}}}}`))
	})
	mux.HandleFunc("/v1/companies/Nobody/postings", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"offset":0,"limit":100,"totalFound":0,"content":[]}`))
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.SmartRecr, c.RetryWait, c.Gap = srv.URL, time.Millisecond, 0
	return c, &details
}

func TestSmartRecruiters(t *testing.T) {
	ctx := context.Background()
	c, details := srFake(t, 230)
	p, _ := c.Provider("smartrecruiters")
	dp, ok := p.(DetailProvider)
	if !ok {
		t.Fatal("smartrecruiters must read descriptions only where asked")
	}

	// a first read: every page, and every description but the one that fails
	jobs, err := p.Fetch(ctx, "Big")
	if err != nil || len(jobs) != 230 || details.Load() != 230 {
		t.Fatalf("%d jobs, %d description requests, %v", len(jobs), details.Load(), err)
	}
	if j := jobs[0]; j.ID != "744000" || j.Title != "Engineer 0" || j.Description != "Write Go\n2 years" || j.NoDetail ||
		!j.Remote || j.Department != "Engineering" || j.Employment != "Full-time, Internship" ||
		j.URL != "https://jobs.smartrecruiters.com/Big/744000" || j.PostedAt.Format("2006-01-02") != "2026-12-19" ||
		len(j.Locations) != 1 || j.Locations[0] != "Pune, MH, India" {
		t.Errorf("first job: %+v", j)
	}
	if j := jobs[1]; !j.NoDetail || j.Description != "" {
		t.Errorf("a description that cannot be read leaves the job listed without one: %+v", j)
	}

	// the next day only the jobs not read before cost a request
	details.Store(0)
	jobs, err = dp.FetchNew(ctx, "Big", func(id string) bool { return id != "744007" && id != "74400229" })
	if err != nil || len(jobs) != 230 || details.Load() != 2 {
		t.Fatalf("known jobs must not be read again: %d jobs, %d requests, %v", len(jobs), details.Load(), err)
	}
	if !jobs[0].NoDetail || jobs[7].NoDetail || jobs[229].NoDetail || jobs[7].Description == "" {
		t.Errorf("only the new jobs carry a description: %v %v %v", jobs[0].NoDetail, jobs[7].NoDetail, jobs[229].NoDetail)
	}

	// one board may not use more than its share of a run
	details.Store(0)
	c.DetailCap = 30
	if jobs, _ = p.Fetch(ctx, "Big"); details.Load() != 30 || jobs[29].NoDetail && jobs[28].NoDetail || !jobs[30].NoDetail {
		t.Errorf("per-board cap: %d requests", details.Load())
	}
	// nor all boards together more than the run's allowance
	details.Store(0)
	c.DetailCap, c.DetailBudget = 0, 50
	p.Fetch(ctx, "Big")
	if details.Load() != 50 {
		t.Errorf("run allowance: %d requests, want 50", details.Load())
	}
	if p.Fetch(ctx, "Big"); details.Load() != 50 {
		t.Errorf("a spent allowance stays spent: %d requests", details.Load())
	}
	details.Store(0)
	c.DetailBudget = -1
	if jobs, err = p.Fetch(ctx, "Big"); err != nil || len(jobs) != 230 || details.Load() != 0 {
		t.Errorf("no allowance: %d jobs, %d requests, %v", len(jobs), details.Load(), err)
	}

	if jobs, err := p.Fetch(ctx, "Nobody"); err != nil || len(jobs) != 0 {
		t.Errorf("an unknown company is an empty board: %v %v", jobs, err)
	}
}

func TestPersonioAndPinpoint(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/personio/acme/xml", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/xml")
		w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<workzag-jobs>
<position>
    <id>2900893</id>
    <office>Köln</office>
    <additionalOffices><office>Berlin</office><office>Köln</office></additionalOffices>
    <department>Data &amp; AI</department>
    <name> Working Student Data Engineering (m/w/d) </name>
    <jobDescriptions>
        <jobDescription><name>Your tasks</name><value><![CDATA[<ul><li>Build pipelines in <b>Python</b></li></ul>]]></value></jobDescription>
        <jobDescription><name>Empty</name><value><![CDATA[ ]]></value></jobDescription>
    </jobDescriptions>
    <employmentType>working_student</employmentType>
    <seniority>entry-level</seniority>
    <createdAt>2026-11-13T15:04:32+00:00</createdAt>
</position>
<position><id> </id><name>No id</name></position>
</workzag-jobs>`))
	})
	mux.HandleFunc("/pinpoint/acme/postings.json", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"data":[{"id":"133034","title":" Support Lead ","url":"https://acme.pinpointhq.com/en/postings/00be0833",
			"description":"<p>Help customers</p>","key_responsibilities":"<ul><li>Run the queue</li></ul>","skills_knowledge_expertise":null,
			"benefits":"<p>Pension</p>","employment_type_text":"Full Time","workplace_type":"remote",
			"compensation_minimum":60000.0,"compensation_maximum":70000.0,"compensation_currency":"gbp","compensation_frequency":"year","compensation_visible":true,
			"job":{"department":{"name":"Support"}},"location":{"name":"Acme - Leeds","city":"Leeds","province":"West Yorkshire"}},
			{"id":"133035","title":"Hidden pay","url":"https://acme.pinpointhq.com/en/postings/11","workplace_type":"onsite",
			"compensation_minimum":10.0,"compensation_maximum":12.0,"compensation_currency":"USD","compensation_frequency":"hour","compensation_visible":false,
			"job":{"department":null},"location":{"name":"HQ","city":null,"province":null}}]}`))
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Personio, c.Pinpoint = srv.URL+"/personio/{board}", srv.URL+"/pinpoint/{board}"
	ctx := context.Background()

	ps, _ := c.Provider("personio")
	jobs, err := ps.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 1 {
		t.Fatalf("a position without an id must be skipped: %v %v", jobs, err)
	}
	if j := jobs[0]; j.ID != "2900893" || j.Title != "Working Student Data Engineering (m/w/d)" || j.Department != "Data & AI" ||
		j.Description != "Your tasks\nBuild pipelines in Python" || j.Employment != "working_student, entry-level" ||
		j.URL != "https://acme.jobs.personio.de/job/2900893" || j.PostedAt.Format("2006-01-02") != "2026-11-13" ||
		len(j.Locations) != 2 || j.Locations[0] != "Köln" || j.Locations[1] != "Berlin" {
		t.Errorf("personio: %+v", j)
	}

	pp, _ := c.Provider("pinpoint")
	jobs, err = pp.Fetch(ctx, "acme")
	if err != nil || len(jobs) != 2 {
		t.Fatal(jobs, err)
	}
	if j := jobs[0]; j.ID != "133034" || j.Title != "Support Lead" || !j.Remote || j.Department != "Support" ||
		j.Description != "Help customers\nRun the queue\nPension" || j.Locations[0] != "Leeds, West Yorkshire" ||
		j.Salary == nil || j.Salary.Min != 60000 || j.Salary.Max != 70000 || j.Salary.Currency != "GBP" || j.Salary.Interval != "year" {
		t.Errorf("pinpoint: %+v %+v", j, j.Salary)
	}
	if j := jobs[1]; j.Salary != nil || j.Remote || j.Locations[0] != "HQ" {
		t.Errorf("pinpoint: pay the company hides must stay hidden: %+v %+v", j, j.Salary)
	}
	for _, p := range []Provider{ps, pp} {
		if _, err := p.Fetch(ctx, "nobody"); !errors.Is(err, ErrBoardNotFound) {
			t.Errorf("%s: want not found, got %v", p.Name(), err)
		}
		if _, err := p.Fetch(ctx, "a.b_c"); !errors.Is(err, ErrBoardNotFound) {
			t.Errorf("%s: a name that cannot be a host is no board, got %v", p.Name(), err)
		}
	}
}

// A host that refuses every request is left alone after GiveUp refusals in a
// row, so a provider throttling all day cannot hold the run for hours.
func TestHostDown(t *testing.T) {
	var hits atomic.Int64
	var ok atomic.Bool
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/boards/", func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if !ok.Load() {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Write([]byte(`{"jobs":[]}`))
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Greenhouse, c.RetryWait, c.Gap, c.Retries, c.GiveUp = srv.URL, time.Millisecond, 0, 1, 4
	c.GiveUpAfter = 0
	gh, _ := c.Provider("greenhouse")
	ctx := context.Background()

	// two boards, two requests each: refused, but the host is not given up on yet
	for _, b := range []string{"a", "b"} {
		if _, err := gh.Fetch(ctx, b); err == nil || errors.Is(err, ErrHostDown) || errors.Is(err, ErrBoardNotFound) {
			t.Fatalf("board %s: %v", b, err)
		}
	}
	if _, err := gh.Fetch(ctx, "c"); !errors.Is(err, ErrHostDown) || hits.Load() != 4 {
		t.Fatalf("after 4 refusals the host is left alone: %v, %d requests", err, hits.Load())
	}

	// an answer in between starts the count again
	c2 := NewClient()
	c2.Greenhouse, c2.RetryWait, c2.Gap, c2.Retries, c2.GiveUp = srv.URL, time.Millisecond, 0, 1, 4
	c2.GiveUpAfter = 0
	gh2, _ := c2.Provider("greenhouse")
	gh2.Fetch(ctx, "a")
	ok.Store(true)
	if _, err := gh2.Fetch(ctx, "b"); err != nil {
		t.Fatal(err)
	}
	ok.Store(false)
	gh2.Fetch(ctx, "c")
	if _, err := gh2.Fetch(ctx, "d"); errors.Is(err, ErrHostDown) {
		t.Errorf("2 refusals, an answer, 2 refusals: not down yet, got %v", err)
	}
}

// A run of server errors, or of no answer at all, is an outage too: without
// this a provider answering 502 all day held every worker until the run
// timed out, and nothing was published.
func TestHostDownOnErrors(t *testing.T) {
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusBadGateway)
	}))
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Greenhouse, c.RetryWait, c.Gap, c.Retries, c.GiveUp = srv.URL, time.Millisecond, 0, 1, 3
	c.GiveUpAfter = 0
	gh, _ := c.Provider("greenhouse")
	ctx := context.Background()
	for _, b := range []string{"a", "b", "c"} {
		if _, err := gh.Fetch(ctx, b); err == nil || errors.Is(err, ErrHostDown) {
			t.Fatalf("board %s: %v", b, err)
		}
	}
	n := hits.Load()
	if _, err := gh.Fetch(ctx, "d"); !errors.Is(err, ErrHostDown) || hits.Load() != n {
		t.Fatalf("after %d server errors the host is left alone: %v, %d more requests", n, err, hits.Load()-n)
	}

	// a server that cannot be reached at all
	dead := httptest.NewServer(http.NotFoundHandler())
	dead.Close()
	c2 := NewClient()
	c2.Greenhouse, c2.RetryWait, c2.Gap, c2.Retries, c2.GiveUp = dead.URL, time.Millisecond, 0, 1, 2
	c2.GiveUpAfter = 0
	gh2, _ := c2.Provider("greenhouse")
	gh2.Fetch(ctx, "a")
	gh2.Fetch(ctx, "b")
	if _, err := gh2.Fetch(ctx, "c"); !errors.Is(err, ErrHostDown) {
		t.Fatalf("an unreachable host is left alone: %v", err)
	}
}

// A burst of refusals is not an outage: the host is only given up on once
// it has refused for GiveUpAfter. (The first live crawl of 5,900 Greenhouse
// boards lost the provider to a minute of throttling.)
func TestThrottleIsWaitedOut(t *testing.T) {
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hits.Add(1) <= 6 {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Write([]byte(`{"jobs":[]}`))
	}))
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Greenhouse, c.RetryWait, c.Gap, c.Retries, c.GiveUp = srv.URL, time.Millisecond, time.Millisecond, 1, 2
	c.GiveUpAfter = time.Hour
	gh, _ := c.Provider("greenhouse")
	ctx := context.Background()
	for _, b := range []string{"a", "b", "c"} { // six refusals, far past GiveUp
		if _, err := gh.Fetch(ctx, b); err == nil || errors.Is(err, ErrHostDown) {
			t.Fatalf("board %s: %v", b, err)
		}
	}
	if _, err := gh.Fetch(ctx, "d"); err != nil {
		t.Fatalf("the host answers again and is read: %v", err)
	}
	// and it is asked more slowly from then on
	c.mu.Lock()
	var g time.Duration
	for _, v := range c.gap {
		g = v
	}
	c.mu.Unlock()
	if g <= c.Gap {
		t.Errorf("gap after throttling is %v, want wider than %v", g, c.Gap)
	}
}
