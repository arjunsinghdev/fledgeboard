package extract

import "testing"

func TestLevel(t *testing.T) {
	cases := map[string]int{
		"Software Engineer Intern (Summer 2027)": LevelIntern,
		"Software Engineer, New Grad":            LevelEntry,
		"Junior Backend Developer":               LevelEntry,
		"Software Engineer":                      LevelMid,
		"Senior Software Engineer, Payments":     LevelSenior,
		"Sr. Data Scientist":                     LevelSenior,
		"Staff Engineer, Infrastructure":         LevelStaff,
		"Engineering Manager, Platform":          LevelManager,
		"Head of Marketing":                      LevelManager,
		"Product Manager":                        LevelMid,
		"Account Manager":                        LevelMid,
		"Executive Assistant to the CEO":         LevelMid,
		"Chief of Staff":                         LevelMid,
		"University Recruiter":                   LevelMid,
	}
	for title, want := range cases {
		if got := Level(title, ""); got != want {
			t.Errorf("Level(%q) = %s, want %s", title, LevelNames[got], LevelNames[want])
		}
	}
	if Level("Software Engineer", "Intern") != LevelIntern {
		t.Error("employment type Intern should win")
	}
}

func TestCategory(t *testing.T) {
	cases := map[string]string{
		"Senior Software Engineer":         "Software engineering",
		"Machine Learning Engineer":        "AI / ML",
		"Data Engineer":                    "Data",
		"Sales Engineer":                   "Sales",
		"Account Executive, Mid-Market":    "Sales",
		"Product Designer":                 "Design",
		"Senior Product Manager, Payments": "Product",
		"Growth Marketing Manager":         "Marketing",
		"Customer Success Manager":         "Customer success & support",
		"Technical Recruiter":              "People & recruiting",
		"Sales Recruiter":                  "People & recruiting",
		"Data Center Technician":           "Operations & finance",
		"Senior Accountant":                "Operations & finance",
		"Corporate Counsel":                "Legal",
		"Mechanical Engineer":              "Hardware",
		"Growth Engineer":                  "Software engineering",
	}
	for title, want := range cases {
		if got := CategoryNames[Category(title, "")]; got != want {
			t.Errorf("Category(%q) = %s, want %s", title, got, want)
		}
	}
}

func TestRegions(t *testing.T) {
	cases := []struct {
		loc  string
		want int
	}{
		{"San Francisco, CA", RegionUS},
		{"Remote - US", RegionUS},
		{"New York City", RegionUS},
		{"Toronto, ON", RegionCanada},
		{"London, UK", RegionUK},
		{"Berlin, Germany", RegionEurope},
		{"Bengaluru, India", RegionIndia},
		{"São Paulo", RegionLatAm},
		{"Singapore", RegionAPAC},
		{"Remote (Anywhere)", RegionAnywhere},
		{"Austin, TX; London", RegionUS | RegionUK},
		{"Munich, DE", RegionEurope},
		{"New Delhi, IN", RegionIndia},
		{"Wilmington, DE", RegionUS},
	}
	for _, c := range cases {
		if got := Regions([]string{c.loc}); got != c.want {
			t.Errorf("Regions(%q) = %b, want %b", c.loc, got, c.want)
		}
	}
	if Regions([]string{"Remote"}) != 0 {
		t.Error("bare Remote names no region")
	}
	if Regions([]string{"Business Development"}) != 0 {
		t.Error("words must not match inside other words")
	}
}

func TestRemote(t *testing.T) {
	if Remote(false, "Software Engineer, Distributed Systems", []string{"Seattle"}) {
		t.Error("distributed systems is not remote")
	}
	if !Remote(false, "Engineer", []string{"Remote - US"}) || Remote(false, "Engineer", []string{"Hybrid Remote, NYC"}) || Remote(false, "Engineer", []string{"New York"}) {
		t.Error("remote detection")
	}
}

func TestVisa(t *testing.T) {
	no := []string{
		"We are unable to sponsor visas for this role.",
		"Applicants must be authorized to work in the US without the need for current or future visa sponsorship.",
		"This role is not eligible for visa sponsorship.",
		"Stripe does not currently sponsor work visas for this position.",
		"Visa sponsorship is not available for this position.",
		"Note: we will not be able to sponsor H-1B visas.",
	}
	yes := []string{
		"We offer visa sponsorship for this role.",
		"Visa sponsorship is available for qualified candidates.",
		"We are able to sponsor visas and help with relocation.",
		"Benefits include relocation and visa support.",
		"H-1B transfers welcome.",
	}
	for _, s := range no {
		if Visa(s) != VisaNo {
			t.Errorf("want No: %q", s)
		}
	}
	for _, s := range yes {
		if Visa(s) != VisaYes {
			t.Errorf("want Yes: %q", s)
		}
	}
	for _, s := range []string{
		"We welcome applicants whether or not you need sponsorship.",
		"We hire people with or without visa sponsorship needs.",
		"Do not worry if you need sponsorship, we can help.",
		"You must have the right to work in the UK, or we can sponsor a visa.",
	} {
		if Visa(s) == VisaNo {
			t.Errorf("false No: %q", s)
		}
	}
	if Visa("We build payments infrastructure.") != VisaUnknown {
		t.Error("unknown")
	}
	if Visa("We offer visa sponsorship. For this role we cannot sponsor.") != VisaNo {
		t.Error("no must win")
	}
}

func TestPayFromText(t *testing.T) {
	cases := []struct {
		text     string
		min, max int
		label    string
	}{
		{"The base salary range for this role is $150,000 - $190,000 per year.", 150000, 190000, "$150k – $190k"},
		{"Pay: $150K–$190K + equity", 150000, 190000, "$150k – $190k"},
		{"Zone A: $180,000 to $220,000 USD. Zone B: $160,000 to $200,000 USD.", 160000, 220000, "$160k – $220k"},
		{"Hourly rate: $45 - $60/hr", 93600, 124800, "$45/hr – $60/hr"},
		{"Salary: £70,000 - £90,000", 88900, 114300, "£70k – £90k"},
		{"The range is $150k - 190k", 150000, 190000, "$150k – $190k"},
	}
	for _, c := range cases {
		p := PayFromText(c.text)
		if p == nil {
			t.Errorf("no pay in %q", c.text)
			continue
		}
		if p.MinUSD != c.min || p.MaxUSD != c.max || p.Text != c.label {
			t.Errorf("%q: got %d–%d %q, want %d–%d %q", c.text, p.MinUSD, p.MaxUSD, p.Text, c.min, c.max, c.label)
		}
	}
	for _, s := range []string{
		"We raised $50 - $100 million from top investors.",
		"Over 2,000 - 3,000 customers",
		"We have $1 - $2 billion in payment volume.",
		"401k matching of 4 - 6%",
	} {
		if p := PayFromText(s); p != nil {
			t.Errorf("false pay %+v in %q", p, s)
		}
	}
}

func TestTechTags(t *testing.T) {
	got := TechTags("You know Python, Go or Rust, React.js and Kubernetes. Experience with AWS and PostgreSQL.")
	want := map[string]bool{"Python": true, "Go": true, "Rust": true, "React": true, "Kubernetes": true, "AWS": true, "PostgreSQL": true}
	for _, g := range got {
		if !want[g] {
			t.Errorf("unexpected tag %s", g)
		}
		delete(want, g)
	}
	if len(want) > 0 {
		t.Errorf("missing tags %v (got %v)", want, got)
	}
	for _, s := range []string{"Our go-to-market team", "We trust you to go and ship", "Rusty pipes", "React quickly to incidents", "JavaScript", "Software Engineering Intern, Spring 2027"} {
		for _, g := range TechTags(s) {
			if g == "Go" || g == "Rust" || g == "React" || g == "Java" || g == "Spring" {
				t.Errorf("false tag %s in %q", g, s)
			}
		}
	}
}

func TestBareDollar(t *testing.T) {
	if p := PayFromText("Salary: $40,000 - $55,000"); p == nil || !p.BareDollar {
		t.Errorf("bare $: %+v", p)
	}
	if p := PayFromText("Salary: $40,000 - $55,000 USD"); p == nil || p.BareDollar {
		t.Errorf("explicit USD: %+v", p)
	}
}

func TestMakePayRejectsJunk(t *testing.T) {
	if MakePay(55000, 75000, "USD", "month") != nil {
		t.Error("$75k a month is a yearly figure")
	}
	if MakePay(12, 1234, "USD", "month") != nil || MakePay(5000000, 5000000, "USD", "year") != nil || MakePay(150000, 190000, "XYZ", "year") != nil {
		t.Error("junk pay accepted")
	}
	if p := MakePay(0, 120000, "USD", "year"); p == nil || p.Text != "$120k" {
		t.Errorf("single value: %+v", p)
	}
}
