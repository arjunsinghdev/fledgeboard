package extract

import (
	"reflect"
	"testing"
)

func TestJobCountries(t *testing.T) {
	name := func(locs ...string) []string {
		out := []string{}
		for _, i := range JobCountries(locs) {
			out = append(out, Countries[i].Name)
		}
		return out
	}
	cases := []struct {
		locs []string
		want []string
	}{
		{[]string{"San Francisco, CA"}, []string{"United States"}},
		{[]string{"Bengaluru, Karnataka, India"}, []string{"India"}},
		{[]string{"Remote - India"}, []string{"India"}},
		{[]string{"Berlin", "London, UK"}, []string{"United Kingdom", "Germany"}},
		{[]string{"Toronto, ON"}, []string{"Canada"}},
		{[]string{"São Paulo, Brazil"}, []string{"Brazil"}},
		{[]string{"Remote"}, []string{}},
		{[]string{"Dublin, Ireland", "Dublin, Ireland"}, []string{"Ireland"}},
		{[]string{"Tel Aviv"}, []string{"Israel"}},
	}
	for _, c := range cases {
		if got := name(c.locs...); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%v: got %v, want %v", c.locs, got, c.want)
		}
	}
}
