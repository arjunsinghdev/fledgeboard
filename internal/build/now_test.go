package build

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/arjunsinghdev/fledgeboard/internal/extract"
)

func TestPlaces(t *testing.T) {
	india := countryIndex("india")
	d := &Dataset{
		Generated: 20000 * 86400, Regions: extract.RegionNames, Countries: extract.CountryNames,
		Companies: []string{"Acme", "Bolt", "No Logo"}, Keys: []string{"lever/acme", "lever/bolt", "lever/none"}, CompanyYC: []bool{false, true, false},
	}
	jobs := []Job{
		{Company: 0, PostedDay: 20000, Countries: []int{india}, Flags: FlagFresher, PayMax: 1},
		{Company: 0, PostedDay: 19990, Countries: []int{india}},
		{Company: 1, PostedDay: 19999, Regions: extract.RegionAnywhere, Flags: FlagRemote | FlagVisaYes}, // open to everyone
		{Company: 1, PostedDay: 19990, Regions: extract.RegionAnywhere},                                  // not remote: nobody's country
		{Company: 2, PostedDay: 19990, Countries: []int{india}},
		{Company: 0, PostedDay: 20000 - hiddenAfter - 1, Countries: []int{india}}, // too old for the list
	}
	got := places(d, jobs, map[string]string{"lever/acme": "a.png", "lever/bolt": "b.png"})
	in := got["c:India"]
	if len(in.Companies) != 2 || in.Companies[0] != (wallCompany{"lever/acme", "Acme", 2}) || in.Companies[1] != (wallCompany{"lever/bolt", "Bolt", 1}) {
		t.Errorf("India's companies: %+v", in.Companies)
	}
	if in.All != (tileCounts{2, 1, 1, 1, 1, 1}) || in.Fresher != (tileCounts{1, 1, 0, 1, 0, 0}) {
		t.Errorf("India's counts: %v %v", in.All, in.Fresher)
	}
	if in.NewNext != [2]int{1, 1} {
		t.Errorf("new after midnight: %v", in.NewNext)
	}
	if n := got["128"].All[2]; n != 1 || len(got["128"].Companies) != 1 {
		t.Errorf("open worldwide: %+v", got["128"])
	}
	if got[""].Companies[0].N != 2 || got[""].Companies[1].N != 2 {
		t.Errorf("anywhere: %+v", got[""].Companies)
	}
}

func TestReadLogos(t *testing.T) {
	dir := t.TempDir()
	if readLogos(dir) != nil {
		t.Error("no file means no list")
	}
	os.MkdirAll(filepath.Join(dir, "logos"), 0o755)
	os.WriteFile(filepath.Join(dir, "logos", "logos.js"), []byte("window.FR_LOGOS = {\"lever/acme\":\"a.png\"};\n"), 0o644)
	if readLogos(dir)["lever/acme"] != "a.png" {
		t.Error("logos.js not read")
	}
	if len(readLogos("../../site")) < 100 {
		t.Error("the site's own logos.js not read")
	}
}
