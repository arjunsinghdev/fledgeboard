package ats

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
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
