package build

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/arjunsinghdev/freshroles/internal/ats"
)

func TestBuildAndPrevious(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	acme := Company{Name: "Acme", ATS: "ashby", Board: "acme"}
	res := []Result{
		{Company: acme, Jobs: []ats.Job{
			{ID: "1", Title: "Senior Backend Engineer", Locations: []string{"Remote - US"}, URL: "https://jobs.example/1",
				Description: "We use Go and PostgreSQL. Salary: $160,000 - $200,000. We sponsor visas: visa sponsorship is available.",
				PostedAt:    now.Add(-48 * time.Hour)},
			{ID: "2", Title: "Software Engineer Intern", Locations: []string{"Bengaluru, India"}, URL: "https://jobs.example/2",
				Description: "We are unable to sponsor visas."},
			{ID: "3", Title: "No URL", URL: "javascript:alert(1)"},
		}},
		{Company: Company{Name: "Down", ATS: "lever", Board: "down"}, Err: errors.New("boom")},
	}
	prev := EmptyPrevious()
	prev.Days["ashby/acme#2"] = int(now.Unix()/86400) - 10
	d, jobs := Build(res, prev, now)
	if len(jobs) != 2 || d.Stats.FailedBoards != 1 || d.Stats.Companies != 1 {
		t.Fatalf("got %d jobs, stats %+v", len(jobs), d.Stats)
	}
	j := jobs[0]
	if j.Title != "Senior Backend Engineer" || j.Flags&FlagRemote == 0 || j.Flags&FlagVisaYes == 0 || j.PayMin != 160000 || j.Pay != "$160k – $200k" {
		t.Errorf("first job: %+v", j)
	}
	if jobs[1].PostedDay != prev.Days["ashby/acme#2"] {
		t.Errorf("job without a date must keep its first-seen day, got %d", jobs[1].PostedDay)
	}
	if jobs[1].Flags&FlagVisaNo == 0 || jobs[1].Level != 1 {
		t.Errorf("intern job: %+v", jobs[1])
	}

	dir := t.TempDir()
	if err := Write(dir, "https://example.test/fr", d, jobs); err != nil {
		t.Fatal(err)
	}
	again, err := LoadPrevious(filepath.Join(dir, "data", "jobs.json"))
	if err != nil || again.Days["ashby/acme#2"] != prev.Days["ashby/acme#2"] || len(again.Boards["ashby/acme"]) != 2 {
		t.Fatalf("round trip: %v %v", again, err)
	}
	var check map[string]any
	b, _ := os.ReadFile(filepath.Join(dir, "data", "jobs.json"))
	if err := json.Unmarshal(b, &check); err != nil {
		t.Fatal(err)
	}
	// tomorrow the board fails: its jobs stay, from the previous dataset
	res[0].Err, res[0].Jobs = errors.New("503"), nil
	d2, jobs2 := Build(res, again, now.Add(24*time.Hour))
	if len(jobs2) != 2 || d2.Stats.CarriedOver != 1 || jobs2[0].Pay != "$160k – $200k" || len(jobs2[0].Tags) == 0 {
		t.Fatalf("carry over: %d jobs, %+v, first %+v", len(jobs2), d2.Stats, jobs2[0])
	}

	feed, _ := os.ReadFile(filepath.Join(dir, "feeds", "visa-sponsorship.xml"))
	if !strings.Contains(string(feed), "Senior Backend Engineer at Acme") || strings.Contains(string(feed), "Intern") {
		t.Errorf("visa feed wrong:\n%s", feed)
	}
}

func TestLoadPreviousMissing(t *testing.T) {
	p, err := LoadPrevious(filepath.Join(t.TempDir(), "nope.json"))
	if err != nil || len(p.Days) != 0 {
		t.Fatal(p, err)
	}
}

func TestDistinct(t *testing.T) {
	got := distinct([]string{"Menlo Park, CA; New York, NY", "Menlo Park, CA", "New York, NY", "London"})
	if len(got) != 2 || got[1] != "London" {
		t.Errorf("%q", got)
	}
}

func TestBareDollarOutsideUS(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	res := []Result{{Company: Company{Name: "X", ATS: "lever", Board: "x"}, Jobs: []ats.Job{
		{ID: "mx", Title: "Engineer", Locations: []string{"Mexico City, Mexico"}, URL: "https://x.test/1", Description: "Pay: $40,000 - $55,000"},
		{ID: "us", Title: "Engineer", Locations: []string{"Austin, TX"}, URL: "https://x.test/2", Description: "Pay: $140,000 - $155,000"},
	}}}
	_, jobs := Build(res, EmptyPrevious(), now)
	for _, j := range jobs {
		if j.ID == "mx" && j.Pay != "" || j.ID == "us" && j.Pay == "" {
			t.Errorf("%s: pay %q", j.ID, j.Pay)
		}
	}
}

func TestCompanyURLPatternRoundTrip(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	gh := Company{Name: "Gh", ATS: "greenhouse", Board: "gh"}
	res := []Result{{Company: gh, Jobs: []ats.Job{
		{ID: "8474396", Title: "A", URL: "https://boards.greenhouse.io/gh/jobs/8474396?gh_jid=8474396"},
		{ID: "8474397", Title: "B", URL: "https://boards.greenhouse.io/gh/jobs/8474397?gh_jid=8474397"},
		{ID: "8474398", Title: "C", URL: "https://careers.gh.example/role?id=8474398"}, // its own link
		{ID: "12", Title: "D", URL: "https://boards.greenhouse.io/gh/jobs/12"},         // id too short to trust
	}}}
	d, jobs := Build(res, EmptyPrevious(), now)
	if d.CompanyURLs[0] != "https://boards.greenhouse.io/gh/jobs/{id}?gh_jid={id}" {
		t.Fatalf("pattern %q", d.CompanyURLs[0])
	}
	urls := map[string]string{}
	for _, r := range d.Jobs {
		urls[r[0].(string)] = r[13].(string)
	}
	if urls["8474396"] != "" || urls["8474397"] != "" || urls["8474398"] == "" || urls["12"] == "" {
		t.Fatalf("stored urls %v", urls)
	}
	dir := t.TempDir()
	if err := Write(dir, "https://x.example", d, jobs); err != nil {
		t.Fatal(err)
	}
	var first Dataset
	if b, err := os.ReadFile(filepath.Join(dir, "data", "first.json")); err != nil || json.Unmarshal(b, &first) != nil || len(first.Jobs) != 4 || len(first.CompanyURLs) != 1 {
		t.Fatalf("first.json: %v, %d jobs", err, len(first.Jobs))
	}
	// next run: the board fails, so yesterday's jobs are carried over with full links
	prev, err := LoadPrevious(filepath.Join(dir, "data", "jobs.json"))
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{}
	for _, j := range jobs {
		want[j.ID] = j.URL
	}
	for _, j := range prev.Boards["greenhouse/gh"] {
		if j.URL != want[j.ID] {
			t.Errorf("job %s: loaded %q, want %q", j.ID, j.URL, want[j.ID])
		}
	}
	d2, jobs2 := Build([]Result{{Company: gh, Err: errors.New("down")}}, prev, now)
	if len(jobs2) != 4 || d2.CompanyURLs[0] != d.CompanyURLs[0] {
		t.Fatalf("carried over %d jobs, pattern %q", len(jobs2), d2.CompanyURLs[0])
	}
	for _, j := range jobs2 {
		if j.URL != want[j.ID] {
			t.Errorf("carried job %s: %q", j.ID, j.URL)
		}
	}
	// a board that is gone takes its jobs with it
	if _, j := Build([]Result{{Company: gh, Err: ats.ErrBoardNotFound}}, prev, now); len(j) != 0 {
		t.Errorf("gone board kept %d jobs", len(j))
	}
	// a board failing for longer than MaxCarryDays stops being carried
	if _, j := Build([]Result{{Company: gh, Err: errors.New("down")}}, prev, now.AddDate(0, 0, MaxCarryDays+1)); len(j) != 0 {
		t.Errorf("stale board kept %d jobs", len(j))
	}
}
