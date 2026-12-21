package build

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/arjunsinghdev/fledgeboard/internal/ats"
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
	// a location stored by an older build is tidied when it is read back
	loc := -1
	for i, f := range check["fields"].([]any) {
		if f == "location" {
			loc = i
		}
	}
	check["jobs"].([]any)[0].([]any)[loc] = "bengaluru, , India · Pune,India,"
	messy, _ := json.Marshal(check)
	mp := filepath.Join(dir, "messy.json")
	if err := os.WriteFile(mp, messy, 0o644); err != nil {
		t.Fatal(err)
	}
	tidy, err := LoadPrevious(mp)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, j := range tidy.Rows {
		if j.Location == "bengaluru, India · Pune, India" {
			found = true
		}
	}
	if !found {
		t.Errorf("stored location not tidied: %+v", tidy.Rows)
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

func TestDistinctTidiesEmptyParts(t *testing.T) {
	got := distinct([]string{"bengaluru, , India", " , ", "Bengaluru, India", "Pune,India,"})
	want := []string{"bengaluru, India", "Pune, India"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("got %q, want %q", got, want)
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

func TestChunkSizes(t *testing.T) {
	for n, want := range map[int][]int{
		0: {}, 1: {1}, FirstChunk: {FirstChunk}, FirstChunk + 1: {FirstChunk, 1},
		FirstChunk + ChunkSize: {FirstChunk, ChunkSize}, FirstChunk + 2*ChunkSize + 7: {FirstChunk, ChunkSize, ChunkSize, 7},
	} {
		got := chunkSizes(n)
		if len(got) != len(want) {
			t.Errorf("%d jobs: got %v, want %v", n, got, want)
			continue
		}
		for i := range got {
			if got[i] != want[i] {
				t.Errorf("%d jobs: got %v, want %v", n, got, want)
			}
		}
	}
}

// The chunk files, read in order, must be jobs.json's rows; meta.json must be
// the rest of the dataset; and chunks left by a bigger run must go.
func TestWriteChunks(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	var posted []ats.Job
	for i := 0; i < FirstChunk+5; i++ {
		id := "job-" + strings.Repeat("0", 4-len(itoa(i))) + itoa(i)
		posted = append(posted, ats.Job{ID: id, Title: "Engineer " + id, Locations: []string{"Pune, India"},
			URL: "https://jobs.example/" + id, PostedAt: now.Add(-time.Duration(i) * time.Hour)})
	}
	res := []Result{{Company: Company{Name: "Acme", ATS: "workable", Board: "acme", YC: true, Small: true}, Jobs: posted},
		{Company: Company{Name: "Plain", ATS: "lever", Board: "plain"}, Jobs: []ats.Job{{ID: "p1", Title: "Designer", URL: "https://jobs.example/p1", PostedAt: now}}}}
	d, jobs := Build(res, EmptyPrevious(), now)
	if d.Stats.YC != FirstChunk+5 || !d.CompanyYC[0] || d.CompanyYC[1] {
		t.Fatalf("yc: stats %+v, companies %v", d.Stats, d.CompanyYC)
	}
	dir := t.TempDir()
	data := filepath.Join(dir, "data")
	os.MkdirAll(data, 0o755)
	os.WriteFile(filepath.Join(data, "jobs-2.json"), []byte(`{"jobs":[]}`), 0o644) // from a bigger run
	os.WriteFile(filepath.Join(data, "jobs-old.json"), []byte(`keep`), 0o644)      // not a chunk
	if err := Write(dir, "https://example.test", d, jobs); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(data, "jobs-2.json")); !os.IsNotExist(err) {
		t.Error("a stale chunk was left behind")
	}
	if _, err := os.Stat(filepath.Join(data, "jobs-old.json")); err != nil {
		t.Error("a file that is not a chunk was removed")
	}

	var meta struct {
		Fields    []string          `json:"fields"`
		Companies []string          `json:"companies"`
		YC        []bool            `json:"company_yc"`
		Chunks    []int             `json:"chunks"`
		Newest    []int             `json:"chunk_newest"`
		Stats     Stats             `json:"stats"`
		Jobs      []json.RawMessage `json:"jobs"`
	}
	b, _ := os.ReadFile(filepath.Join(data, "meta.json"))
	if err := json.Unmarshal(b, &meta); err != nil {
		t.Fatal(err)
	}
	var top map[string]json.RawMessage
	json.Unmarshal(b, &top)
	if _, has := top["jobs"]; has || meta.Jobs != nil {
		t.Error("meta.json must not hold the jobs")
	}
	if len(meta.Chunks) != 2 || meta.Chunks[0] != FirstChunk || meta.Chunks[1] != 6 || len(meta.Fields) != len(Fields) ||
		len(meta.Companies) != 2 || !meta.YC[0] || meta.Stats.Jobs != FirstChunk+6 {
		t.Errorf("meta: chunks %v, %d fields, companies %v, stats %+v", meta.Chunks, len(meta.Fields), meta.Companies, meta.Stats)
	}

	var all struct {
		Jobs [][]any `json:"jobs"`
	}
	b, _ = os.ReadFile(filepath.Join(data, "jobs.json"))
	if err := json.Unmarshal(b, &all); err != nil {
		t.Fatal(err)
	}
	var joined [][]any
	for i, n := range meta.Chunks {
		var c struct {
			Jobs [][]any `json:"jobs"`
		}
		b, err := os.ReadFile(filepath.Join(data, "jobs-"+itoa(i)+".json"))
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(b, &c); err != nil || len(c.Jobs) != n {
			t.Fatalf("chunk %d: %d rows, want %d (%v)", i, len(c.Jobs), n, err)
		}
		joined = append(joined, c.Jobs...)
	}
	// each chunk's newest day is its first row's, so the site can skip the old ones
	if len(meta.Newest) != 2 || meta.Newest[0] != rowDay(joined[0]) || meta.Newest[1] != rowDay(joined[FirstChunk]) ||
		meta.Newest[0] != int(now.Unix()/86400) || meta.Newest[1] >= meta.Newest[0] {
		t.Errorf("chunk_newest %v", meta.Newest)
	}
	want, _ := json.Marshal(all.Jobs)
	got, _ := json.Marshal(joined)
	if string(got) != string(want) {
		t.Error("the chunks, joined, are not jobs.json's rows in order")
	}
	if d.Jobs == nil {
		t.Error("writing meta.json emptied the dataset")
	}
}

func itoa(i int) string { return strconv.Itoa(i) }

// An on-site job at "Global" offices is not open worldwide; "Anywhere" is, and is remote.
func TestWorldwideNeedsRemote(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	res := []Result{{Company: Company{Name: "Acme", ATS: "ashby", Board: "acme"}, Jobs: []ats.Job{
		{ID: "1", Title: "Office Manager", Locations: []string{"Global"}, URL: "https://jobs.example/1", PostedAt: now},
		{ID: "2", Title: "Engineer", Locations: []string{"Anywhere"}, URL: "https://jobs.example/2", PostedAt: now},
		{ID: "3", Title: "Engineer", Locations: []string{"All locations"}, Remote: true, URL: "https://jobs.example/3", PostedAt: now},
	}}}
	_, jobs := Build(res, EmptyPrevious(), now)
	by := map[string]Job{}
	for _, j := range jobs {
		by[j.ID] = j
	}
	if j := by["1"]; j.Regions != 0 || j.Flags&FlagRemote != 0 {
		t.Errorf("on-site Global job: regions %d flags %d", j.Regions, j.Flags)
	}
	for _, id := range []string{"2", "3"} {
		if j := by[id]; j.Flags&FlagRemote == 0 || j.Regions == 0 {
			t.Errorf("job %s should be remote and open worldwide: regions %d flags %d", id, j.Regions, j.Flags)
		}
	}
	india := Feeds[3]
	if india.File != "india-freshers.xml" {
		t.Fatal("feed order changed")
	}
	if india.Match(Job{Flags: FlagFresher, Regions: 128}) || !india.Match(Job{Flags: FlagFresher | FlagRemote, Regions: 128}) || !india.Match(Job{Flags: FlagFresher, Regions: 16}) {
		t.Error("India freshers feed: worldwide jobs count only when remote")
	}
}

// A board that charges a request per description is read in full once; after
// that a known job comes back without its text and keeps what was read.
func TestDescriptionReadOnce(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	big := Company{Name: "Big", ATS: "smartrecruiters", Board: "Big"}
	list := func(read ...bool) []ats.Job {
		jobs := []ats.Job{
			{ID: "7440001", Title: "Backend Engineer", Locations: []string{"Austin, TX, United States"}, URL: "https://jobs.smartrecruiters.com/Big/7440001",
				Description: "Go and Kubernetes. 0-1 years of experience. $90,000 - $110,000 a year. Visa sponsorship is available.", PostedAt: now.Add(-72 * time.Hour)},
			{ID: "7440002", Title: "Data Analyst", Locations: []string{"Pune, India"}, URL: "https://jobs.smartrecruiters.com/Big/7440002",
				Description: "SQL and Python. 3+ years of experience.", PostedAt: now.Add(-24 * time.Hour)},
		}
		for i := range jobs {
			if !read[i] {
				jobs[i].Description, jobs[i].NoDetail = "", true
			}
		}
		return jobs
	}

	// day 1: the allowance covers the first job only
	d, jobs := Build([]Result{{Company: big, Jobs: list(true, false)}}, EmptyPrevious(), now)
	by := map[string]Job{}
	for _, j := range jobs {
		by[j.ID] = j
	}
	first := by["7440001"]
	if first.Flags&FlagNoDetail != 0 || first.Flags&FlagVisaYes == 0 || first.Flags&FlagFresher == 0 || first.PayMin != 90000 || len(first.Tags) < 2 || first.Exp != 0 {
		t.Fatalf("read job: %+v", first)
	}
	if j := by["7440002"]; j.Flags&FlagNoDetail == 0 || j.Exp != -1 || len(j.Tags) != 0 {
		t.Fatalf("a job not read yet must say so: %+v", j)
	}
	dir := t.TempDir()
	if err := Write(dir, "https://example.test", d, jobs); err != nil {
		t.Fatal(err)
	}
	prev, err := LoadPrevious(filepath.Join(dir, "data", "jobs.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !prev.Read(big.Key(), "7440001") || prev.Read(big.Key(), "7440002") || prev.Read(big.Key(), "nope") {
		t.Fatalf("only the job whose text was read counts as read")
	}

	// day 2: the first is known (no text today), the second is read now; the
	// crawl hands Build rows, not postings
	day2 := list(false, true)
	// the list's card is thinner than the posting page that was read on day 1
	day2[0].Title, day2[0].Locations = "Backend Eng", []string{"Austin"}
	rows := Rows(day2, big.Key(), prev, now.Add(24*time.Hour))
	_, jobs = Build([]Result{{Company: big, Rows: rows}}, prev, now.Add(24*time.Hour))
	for _, j := range jobs {
		by[j.ID] = j
	}
	if j := by["7440001"]; j.Flags != first.Flags || j.Pay != first.Pay || j.PayMax != first.PayMax || j.Exp != first.Exp ||
		len(j.Tags) != len(first.Tags) || j.PostedDay != first.PostedDay {
		t.Errorf("a known job keeps what its text said:\n got %+v\nwant %+v", j, first)
	}
	if j := by["7440001"]; j.Title != first.Title || j.Location != first.Location || len(j.Countries) != len(first.Countries) || j.Level != first.Level {
		t.Errorf("a known job keeps the title and places its page gave: %+v", j)
	}
	if j := by["7440002"]; j.Flags&FlagNoDetail != 0 || j.Exp != 3 || len(j.Tags) != 2 {
		t.Errorf("a job read a day late: %+v", j)
	}

	// a rebuild from the stored rows reads nothing and keeps the day the
	// board was last read
	seen := prev.Seen[big.Key()]
	d, jobs = Build([]Result{{Company: big, Rows: prev.Boards[big.Key()], Seen: seen}, {Company: Company{Name: "New", ATS: "lever", Board: "new"}, Rows: []Job{}}},
		prev, time.Unix(prev.Generated, 0).Add(72*time.Hour))
	if len(jobs) != 2 || len(d.Companies) != 1 || d.CompanySeen[0] != seen || seen == 0 {
		t.Errorf("rebuild: %d jobs, companies %v, seen %v (want %d)", len(jobs), d.Companies, d.CompanySeen, seen)
	}
}
