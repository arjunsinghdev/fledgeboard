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
		{[]string{"Vienna, VA"}, []string{"United States"}},
		{[]string{"Dublin, OH"}, []string{"United States"}},
		{[]string{"Melbourne, FL"}, []string{"United States"}},
		{[]string{"Birmingham, AL"}, []string{"United States"}},
		{[]string{"London, ON"}, []string{"Canada"}},
		{[]string{"Albuquerque, New Mexico"}, []string{"United States"}},
		{[]string{"Sydney, New South Wales, Australia"}, []string{"Australia"}},
		{[]string{"Porto Alegre, Brazil"}, []string{"Brazil"}},
		{[]string{"Lucknow, IN"}, []string{"India"}},
		{[]string{"Delhi, IN"}, []string{"India"}},
		{[]string{"Munich, DE"}, []string{"Germany"}},
	}
	for _, c := range cases {
		if got := name(c.locs...); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%v: got %v, want %v", c.locs, got, c.want)
		}
	}
}
