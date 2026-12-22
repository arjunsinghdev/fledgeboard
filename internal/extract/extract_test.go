package extract

import (
	"strings"
	"testing"
)

func TestLevel(t *testing.T) {
	cases := map[string]int{
		"Software Engineer Intern (Summer 2027)":  LevelIntern,
		"Software Engineer, New Grad":             LevelEntry,
		"Praktikant (m/w/d) Softwareentwicklung":  LevelIntern,
		"Werkstudent (m/w/d) Data Engineering":    LevelIntern,
		"Stagiaire développeur web H/F":           LevelIntern,
		"Meeloopstage Finance":                    LevelIntern,
		"Ausbildung zum Fachinformatiker (m/w/d)": LevelEntry,
		"Trainee Sales (m/w/d)":                   LevelEntry,
		"Stage Manager":                           LevelMid,
		"Late Stage Clinical Scientist":           LevelMid,
		"Junior Backend Developer":                LevelEntry,
		"Software Engineer":                       LevelMid,
		"Senior Software Engineer, Payments":      LevelSenior,
		"Sr. Data Scientist":                      LevelSenior,
		"Staff Engineer, Infrastructure":          LevelStaff,
		"Engineering Manager, Platform":           LevelManager,
		"Head of Marketing":                       LevelManager,
		"Product Manager":                         LevelMid,
		"Account Manager":                         LevelMid,
		"Executive Assistant to the CEO":          LevelMid,
		"Chief of Staff":                          LevelMid,
		"University Recruiter":                    LevelMid,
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
		"Business Analyst":                 "Data",
		"Cybersecurity Analyst":            "Software engineering",
		"Treasury Analyst":                 "Operations & finance",
		"Revenue Operations Analyst":       "Data",
		"Sales Analyst":                    "Data",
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

func TestExperience(t *testing.T) {
	cases := map[string]int{
		"Requirements: 3+ years of experience in data analysis.":                      3,
		"0-1 years of experience with SQL and Excel":                                  0,
		"1 year of professional experience":                                           1,
		"5+ years of software engineering experience; 2+ years of experience with Go": 5,
		"We have been around for 10 years.":                                           -1,
		"Experience with Power BI is a plus.":                                         -1,
		"2–4 yrs of relevant work experience":                                         2,
		"Founded 10 years ago, our experienced team":                                  -1,
		"We have 15 years of industry experience serving clients":                     -1,
		"This is a 1 year contract role, experience with SQL":                         -1,
		"Over the next 2 years you will gain experience":                              -1,
		"At least three years of experience in analytics":                             3,
		"Experience: 2-5 Years":                                                       2,
		"We require 3+ years of experience with SQL":                                  3,
		"Our ideal candidate has 2 years of experience":                               2,
		"one year of experience with Excel":                                           1,
	}
	for s, want := range cases {
		if got := Experience(s); got != want {
			t.Errorf("Experience(%q) = %d, want %d", s, got, want)
		}
	}
}

func TestFresher(t *testing.T) {
	if !Fresher(LevelMid, 0, "") || !Fresher(LevelMid, 1, "") || Fresher(LevelMid, 3, "freshers welcome") {
		t.Error("years decide")
	}
	if Fresher(LevelMid, -1, "This is not an entry-level role") || Fresher(LevelMid, -1, "not suitable for freshers") {
		t.Error("negated fresher text")
	}
	if !Fresher(LevelMid, -1, "Freshers are welcome to apply") || Fresher(LevelMid, -1, "Great team") {
		t.Error("text decides when years are unknown")
	}
	if Fresher(LevelEntry, 2, "") || !Fresher(LevelEntry, -1, "") {
		t.Error("years beat an entry-level title")
	}
	if !Fresher(LevelIntern, 5, "") || Fresher(LevelSenior, 0, "") {
		t.Error("level decides first")
	}
}

func TestNeedsCredential(t *testing.T) {
	for _, s := range []string{"Psychiatrist (MD/DO) – Oregon | Remote | Contract", "Endodontist", "General Dentist", "Telepsychiatrist", "Early-Career Physician Apprentice Program",
		"New Grad Veterinarian", "Graduate Veterinary Surgeon", "Care Coordinator, RN (MSHO)", "Nurse Practitioner / Physician Assistant", "Remote GI APP (NP/PA)", "Licensed Practical Nurse",
		"Associate Attorney", "Legal Counsel", "Speech-Language Pathologist (SLP)", "Physical Therapist", "Obstetrician/Gynecologist (OB/GYN)", "Postdoctoral AI Scientist", "Clinical Pharmacist"} {
		if !NeedsCredential(LevelMid, s) {
			t.Errorf("%q needs a licence or doctorate", s)
		}
	}
	for _, s := range []string{"Software Engineer", "Data Analyst", "Nursery Practitioner Qualified L2/L3", "Veterinary Receptionist", "Physician Recruiter", "Trainee Solicitor", "Junior Attorney / Paralegal, Sales Contracts",
		"Entry-Level Geologist", "Territory Account Executive, SMB - Annapolis, MD", "7pm Equipment Operator-NP", "Academic Counsellor", "Machine Learning Engineer (MS/PhD)", "Pharmacy Technician"} {
		if NeedsCredential(LevelMid, s) {
			t.Errorf("%q is open without a licence", s)
		}
	}
	if !NeedsCredential(LevelIntern, "PhD Research Intern") || NeedsCredential(LevelIntern, "2027 Summer Intern, MS/PhD") || NeedsCredential(LevelIntern, "Legal Intern, General Counsel") {
		t.Error("internships: only the ones for doctorate students are out")
	}
}

func TestAnalystSkills(t *testing.T) {
	got := strings.Join(TechTags("Strong Excel, Power BI and PowerPoint skills. SQL, Python or R. Experience with A/B testing."), ",")
	for _, want := range []string{"Excel", "Power BI", "PowerPoint", "SQL", "Python", "R", "A/B testing"} {
		if !strings.Contains(","+got+",", ","+want+",") {
			t.Errorf("missing %s in %s", want, got)
		}
	}
	for _, s := range []string{"You will excel in a fast-paced team", "R&D team", "Our HR team", "experience in R&D", "Excel at building things.", "We value experimentation"} {
		for _, g := range TechTags(s) {
			if g == "Excel" || g == "R" || g == "A/B testing" {
				t.Errorf("false %s in %q", g, s)
			}
		}
	}
}

func TestReviewCases(t *testing.T) {
	for _, c := range []struct {
		title string
		want  int
	}{{"Senior PCBA Design Engineer", 12}, {"ASIC Design Engineer", 12}, {"Product Designer", 4}, {"Product Manager, Hardware", 5}, {"IT Support Technician", 8}} {
		if got := Category(c.title, ""); got != c.want {
			t.Errorf("Category(%q) = %d, want %d", c.title, got, c.want)
		}
	}
	if Visa("We are happy to sponsor your conference attendance.") == VisaYes {
		t.Error("conference sponsorship read as visa")
	}
	if Visa("We are able to sponsor U.S. work visas.") != VisaYes {
		t.Error("U.S. work visas missed")
	}
	if Fresher(LevelMid, -1, "You will mentor new grads and interns.") {
		t.Error("mentoring new grads made the job fresher-friendly")
	}
	if !Fresher(LevelMid, -1, "We hire and train recent graduates.") {
		t.Error("welcoming text lost")
	}
	if p := MakePay(400000, 600000, "INR", "year"); p == nil {
		t.Error("INR fresher salary dropped")
	}
}

func TestWorldwide(t *testing.T) {
	for _, c := range []struct {
		locs       []string
		remote     bool
		wantAny    bool
		wantRemote bool
	}{
		{[]string{"Global"}, false, false, false},
		{[]string{"All locations"}, false, false, false},
		{[]string{"Global"}, true, true, true},
		{[]string{"Anywhere"}, false, true, true},
		{[]string{"Worldwide"}, false, true, true},
		{[]string{"Work from anywhere"}, false, true, true},
		{[]string{"Worldwide (hybrid)"}, false, false, false},
		{[]string{"Berlin"}, true, false, true},
	} {
		regions, remote := Worldwide(Regions(c.locs), c.remote, c.locs)
		if (regions&RegionAnywhere != 0) != c.wantAny || remote != c.wantRemote {
			t.Errorf("%v remote=%v: anywhere=%v remote=%v", c.locs, c.remote, regions&RegionAnywhere != 0, remote)
		}
	}
}
