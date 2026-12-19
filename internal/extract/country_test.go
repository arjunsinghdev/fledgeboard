package extract

import (
	"reflect"
	"testing"
)

func TestNotWorldwide(t *testing.T) {
	for _, l := range []string{"U.S. Anywhere", "Remote - USA · All locations", "Anywhere in the United States", "Global - Remote North America", "Global Offices"} {
		if Regions([]string{l})&RegionAnywhere != 0 {
			t.Errorf("%q read as open worldwide", l)
		}
	}
	if Regions([]string{"Remote - Anywhere"})&RegionAnywhere == 0 {
		t.Error("Remote - Anywhere lost")
	}
}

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
		{[]string{"Remote - Europe or New York, NY"}, []string{"United States"}},
		{[]string{"Paris and San Francisco, CA"}, []string{"United States", "France"}},
		{[]string{"Toronto, CA"}, []string{"Canada"}},
		{[]string{"Birmingham, Alabama, United States"}, []string{"United States"}},
		{[]string{"Vancouver, Washington"}, []string{"United States"}},
		{[]string{"US-CA-Dublin"}, []string{"United States"}},
		{[]string{"U.S. Anywhere"}, []string{"United States"}},
		{[]string{"London, ON or New York, NY"}, []string{"United States", "Canada"}},
		{[]string{"Berlin or Austin, TX"}, []string{"United States", "Germany"}},
		{[]string{"Remote India or Austin, TX"}, []string{"United States", "India"}},
	}
	for _, c := range cases {
		if got := name(c.locs...); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%v: got %v, want %v", c.locs, got, c.want)
		}
	}
}
