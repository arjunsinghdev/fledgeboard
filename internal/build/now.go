package build

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strconv"

	"github.com/arjunsinghdev/fledgeboard/internal/extract"
)

// now.json holds what the top of the page shows for each place someone can
// pick: the companies hiring most, and the numbers on the quick filters. The
// page could count these itself, but only after downloading every job.

// WallSize is how many companies the "Hiring now" wall shows.
const WallSize = 12

// hiddenAfter is how many days a job stays in the default list (OLD in app.js).
const hiddenAfter = 60

// tileCounts are in the page's order: new, fresher, remote, pay, visa, YC.
type tileCounts [6]int

type wallCompany struct {
	Key  string `json:"key"`
	Name string `json:"name"`
	N    int    `json:"n"`
}

type place struct {
	Companies []wallCompany `json:"companies"`
	All       tileCounts    `json:"all"`
	Fresher   tileCounts    `json:"fresher"` // the same with "Open to freshers" on
	// NewNext is "new" (all, freshers) as it will be once the date changes: the
	// page goes by the visitor's clock, and the next crawl is hours after midnight.
	NewNext [2]int `json:"new_next"`
}

// places works out every place, keyed by the value of the page's location
// menu: "" for anywhere, a region's bit, or "c:" and a country's name. Only
// companies with a logo go on the wall; nil logos means any company.
func places(d *Dataset, jobs []Job, logos map[string]string) map[string]place {
	today := int(d.Generated / 86400)
	var recent []Job
	for _, j := range jobs {
		if j.PostedDay >= today-hiddenAfter {
			recent = append(recent, j)
		}
	}
	out := map[string]place{}
	add := func(key string, match func(Job) bool) {
		var p place
		open := map[int]int{}
		for _, j := range recent {
			if !match(j) {
				continue
			}
			open[j.Company]++
			fresher := j.Flags&FlagFresher != 0
			if j.PostedDay >= today {
				p.NewNext[0]++
				if fresher {
					p.NewNext[1]++
				}
			}
			for i, on := range [...]bool{
				j.PostedDay >= today-1, fresher, j.Flags&FlagRemote != 0,
				j.PayMax > 0, j.Flags&FlagVisaYes != 0, d.CompanyYC[j.Company],
			} {
				if on {
					p.All[i]++
					if fresher {
						p.Fresher[i]++
					}
				}
			}
		}
		p.Companies = []wallCompany{}
		for c, n := range open {
			if logos == nil || logos[d.Keys[c]] != "" {
				p.Companies = append(p.Companies, wallCompany{d.Keys[c], d.Companies[c], n})
			}
		}
		sort.Slice(p.Companies, func(a, b int) bool {
			x, y := p.Companies[a], p.Companies[b]
			if x.N != y.N {
				return x.N > y.N
			}
			if x.Name != y.Name {
				return x.Name < y.Name
			}
			return x.Key < y.Key
		})
		p.Companies = p.Companies[:min(len(p.Companies), WallSize)]
		out[key] = p
	}
	add("", func(Job) bool { return true })
	for i := range d.Regions {
		bit := 1 << i
		add(strconv.Itoa(bit), func(j Job) bool {
			world := j.Regions&extract.RegionAnywhere != 0 && j.Flags&FlagRemote != 0
			return world || bit != extract.RegionAnywhere && j.Regions&bit != 0
		})
	}
	for i, name := range d.Countries {
		add("c:"+name, func(j Job) bool { return inCountry(j, i) })
	}
	return out
}

// readLogos reads the page's list of company logos, or nil if there is none.
func readLogos(dir string) map[string]string {
	b, err := os.ReadFile(filepath.Join(dir, "logos", "logos.js"))
	if err != nil {
		return nil
	}
	_, b, _ = bytes.Cut(b, []byte("="))
	var logos map[string]string
	if json.Unmarshal(bytes.TrimRight(bytes.TrimSpace(b), ";"), &logos) != nil {
		return nil
	}
	return logos
}

func writeNow(dir string, d *Dataset, jobs []Job) error {
	b, err := json.Marshal(struct {
		Generated int64            `json:"generated"`
		Places    map[string]place `json:"places"`
	}{d.Generated, places(d, jobs, readLogos(dir))})
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "data", "now.json"), b, 0o644)
}
