package main

import (
	"reflect"
	"testing"

	"github.com/arjunsinghdev/fledgeboard/internal/ats"
	"github.com/arjunsinghdev/fledgeboard/internal/build"
)

func TestParseCandidates(t *testing.T) {
	got := parseCandidates("# AI\nOpenAI\n\nScale AI | scaleai, scale | yc\nopenai | dup\nTiny Co | tiny | YC small team=12 team=x site=tiny.co\n | nameless\n")
	want := []candidate{
		{name: "OpenAI", slugs: []string{"openai"}},
		{name: "Scale AI", slugs: []string{"scaleai", "scale"}, yc: true},
		{name: "Tiny Co", slugs: []string{"tiny"}, yc: true, small: true, team: 12, site: "tiny.co"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
}

func TestKnown(t *testing.T) {
	have := build.Company{Name: "Atlas", ATS: "lever", Board: "atlas-hq"}
	if !known(have, candidate{name: "atlas", slugs: []string{"atlas"}}) {
		t.Error("a plain candidate with the same name is already on the list")
	}
	if known(have, candidate{name: "Atlas", slugs: []string{"atlas"}, yc: true}) {
		t.Error("a YC mark must not land on a namesake with another board")
	}
	if !known(have, candidate{name: "Atlas", slugs: []string{"atlas", "Atlas-HQ"}, yc: true}) {
		t.Error("same name and board is the same company")
	}
}

func TestPinned(t *testing.T) {
	if on, board, named := pinned("Workable:acme"); len(on) != 1 || on[0] != "workable" || board != "acme" || !named {
		t.Errorf("pinned: %v %q %v", on, board, named)
	}
	if on, board, named := pinned("acme"); len(on) != len(ats.Probed) || board != "acme" || named {
		t.Errorf("plain: %v %q %v", on, board, named)
	}
	for _, p := range ats.Probed {
		if p == "workable" || p == "recruitee" {
			t.Errorf("%s must not be asked about guessed names", p)
		}
	}
	if on, board, named := pinned("nosuch:acme"); len(on) != len(ats.Probed) || named || ats.ValidBoard(board) {
		t.Errorf("an unknown ATS is not a pin, and the slug is then invalid: %v %q", on, board)
	}
}

func TestMergeCompanies(t *testing.T) {
	have := []build.Company{
		{Name: "Zed", ATS: "ashby", Board: "zed", Small: true},
		{Name: "Acme", ATS: "lever", Board: "acme"},
	}
	found := []build.Company{
		{Name: "Acme Inc", ATS: "lever", Board: "acme", YC: true},
		{Name: "Bolt", ATS: "workable", Board: "bolt", YC: true, Small: true},
		{Name: "Bolt again", ATS: "workable", Board: "bolt"},
	}
	got := mergeCompanies(have, found)
	want := []build.Company{
		{Name: "Acme", ATS: "lever", Board: "acme", YC: true},
		{Name: "Bolt", ATS: "workable", Board: "bolt", YC: true, Small: true},
		{Name: "Zed", ATS: "ashby", Board: "zed", Small: true},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
	if have[1].YC {
		t.Error("the list passed in was changed")
	}
}

func TestYCCandidates(t *testing.T) {
	got := ycCandidates([]ycCompany{
		{Name: "Circuit Hub", Slug: "circuithub", Website: "https://www.circuit-hub.co.uk/about", Status: "Active", IsHiring: true, TeamSize: 58},
		{Name: "Tiny", Slug: "tiny", Website: "https://tiny.dev", Status: "Active", IsHiring: true, TeamSize: 4},
		{Name: "Big | Co", Slug: "bigco", Status: "Public", TopCompany: true, TeamSize: 9000},
		{Name: "Gone", Slug: "gone", Status: "Inactive", IsHiring: true},
		{Name: "Quiet", Slug: "quiet", Status: "Active", TeamSize: LikelyHiring - 1},
		{Name: "Sizable", Slug: "sizable", Status: "Active", TeamSize: LikelyHiring},
		{Name: "tiny", Slug: "tiny-2", Status: "Active", IsHiring: true},
	})
	want := []string{
		"Big Co | bigco, big-co | yc team=9000",
		"Circuit Hub | circuithub, circuit-hub | yc team=58 site=circuit-hub.co.uk",
		"Sizable | sizable | yc small team=25",
		"Tiny | tiny | yc small team=4 site=tiny.dev",
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %q", got)
	}
}

func TestTooManyOpenings(t *testing.T) {
	for _, c := range []struct {
		jobs, team int
		want       bool
	}{{2750, 25, true}, {81, 40, true}, {80, 40, false}, {20, 3, false}, {21, 3, true}, {5000, 0, false}} {
		if got := tooManyOpenings(c.jobs, c.team); got != c.want {
			t.Errorf("%d openings, %d people: got %v", c.jobs, c.team, got)
		}
	}
}

func TestVouched(t *testing.T) {
	if !vouched([]ats.Job{{Description: "plain"}, {Description: "We are backed by Y Combinator (S21)."}}, "") {
		t.Error("a posting that mentions Y Combinator vouches for the board")
	}
	if !vouched([]ats.Job{{Description: "A YC-backed startup"}}, "") {
		t.Error("YC as a word counts")
	}
	if !vouched([]ats.Job{{Description: "Write to jobs@Tiny.dev"}}, "tiny.dev") || !vouched([]ats.Job{{URL: "https://careers.tiny.dev/o/1"}}, "tiny.dev") {
		t.Error("the company's own website counts, in the text or the link")
	}
	if vouched([]ats.Job{{Description: "NYC office, agency work", URL: "https://jobs.lever.co/tiny/1"}}, "tiny.dev") || vouched(nil, "tiny.dev") {
		t.Error("nothing here ties the board to the company")
	}
}

func TestOwnName(t *testing.T) {
	for _, c := range []struct {
		board, site string
		want        bool
	}{
		{"assemblyai", "assemblyai.com", true}, {"Gecko-Robotics", "geckorobotics.com", true}, {"hightouch", "app.hightouch.co.uk", true},
		{"extend", "extend.ai", false}, {"pulse", "runpulse.com", false}, {"apollo", "apollographql.com", false}, {"assemblyai", "", false},
	} {
		if got := ownName(c.board, c.site); got != c.want {
			t.Errorf("%s / %s: got %v", c.board, c.site, got)
		}
	}
}

func TestSiteLabel(t *testing.T) {
	for in, want := range map[string]string{
		"https://www.circuithub.com/x": "circuithub", "http://acme.co.uk": "acme", "https://app.acme.io": "acme",
		"": "", "not a url": "", "https://localhost": "",
	} {
		if got := siteLabel(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

func TestNamedIn(t *testing.T) {
	jobs := []ats.Job{{Description: "At Arc, we build boats."}, {Description: "Join Arc's team"}, {Description: "search the archive"}}
	if !namedIn(jobs, "Arc") {
		t.Error("named in two of three postings")
	}
	if namedIn([]ats.Job{{Description: "an arc of search, Arcade, monarch", URL: "https://jobs.lever.co/Arc/1"}}, "Arc") {
		t.Error("another word or the URL must not count")
	}
	if namedIn(nil, "Arc") {
		t.Error("no postings, no match")
	}
}
