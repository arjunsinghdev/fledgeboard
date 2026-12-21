package build

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBrowsePages(t *testing.T) {
	if countryOf("country-india-data") != "india" || countryOf("country-united-states") != "united-states" || countryOf("role-data") != "" {
		t.Fatalf("countryOf: %q %q", countryOf("country-india-data"), countryOf("country-united-states"))
	}
	if !isCountryPage("country-india") || isCountryPage("country-india-data") {
		t.Fatal("isCountryPage")
	}
	d := &Dataset{Generated: 20000 * 86400, Companies: []string{"Acme <Labs>"}}
	var jobs []Job
	for i := 0; i < MinPageJobs; i++ {
		jobs = append(jobs, Job{ID: string(rune('a' + i)), Title: "Data <b>Analyst</b>", Category: 3, PostedDay: 20000, URL: "https://acme.example/jobs/1"})
	}
	dir := t.TempDir()
	stale := filepath.Join(dir, "jobs", "country-nowhere")
	os.MkdirAll(stale, 0o755)
	if err := writePages(dir, "https://example.test", append(Feeds, MoreFeeds()...), d, jobs); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(dir, "jobs", "role-data", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	if strings.Contains(s, "<b>Analyst</b>") || strings.Contains(s, "Acme <Labs>") || !strings.Contains(s, "Data &lt;b&gt;Analyst&lt;/b&gt;") {
		t.Error("titles and names must be escaped")
	}
	if !strings.Contains(s, `<link rel="canonical" href="https://example.test/jobs/role-data/">`) {
		t.Error("canonical")
	}
	// the breadcrumb data is valid JSON with the page's own name and address
	for _, c := range []struct{ file, last string }{{"role-data", "https://example.test/jobs/role-data/"}, {"", "https://example.test/jobs/"}} {
		b, _ := os.ReadFile(filepath.Join(dir, "jobs", c.file, "index.html"))
		_, ld, ok := strings.Cut(string(b), `<script type="application/ld+json">`)
		ld, _, _ = strings.Cut(ld, "</script>")
		var crumbs struct {
			Items []struct {
				Name, Item string
			} `json:"itemListElement"`
		}
		if err := json.Unmarshal([]byte(ld), &crumbs); !ok || err != nil || len(crumbs.Items) < 2 || crumbs.Items[0].Item != "https://example.test/" || crumbs.Items[len(crumbs.Items)-1].Item != c.last {
			t.Errorf("breadcrumbs on %q: %v %+v\n%s", c.file, err, crumbs, ld)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "jobs", "role-design")); err == nil {
		t.Error("a page with too few jobs must not be written")
	}
	if _, err := os.Stat(filepath.Join(dir, "jobs", "role-data-remote")); err == nil {
		t.Error("remote variants are left out")
	}
	if _, err := os.Stat(stale); err == nil {
		t.Error("a page left from an earlier day must go")
	}
	sm, _ := os.ReadFile(filepath.Join(dir, "sitemap.xml"))
	if !strings.Contains(string(sm), "https://example.test/jobs/role-data/") {
		t.Error("sitemap")
	}
}
