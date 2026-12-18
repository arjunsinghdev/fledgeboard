package ats

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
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
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.Greenhouse, c.Lever, c.Ashby = srv.URL, srv.URL, srv.URL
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

	if _, err := gh.Fetch(ctx, "nobody"); !errors.Is(err, ErrBoardNotFound) {
		t.Errorf("want not found, got %v", err)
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
