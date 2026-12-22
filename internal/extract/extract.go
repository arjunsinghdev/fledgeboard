// Package extract reads a job posting and works out what job seekers filter
// on: level, kind of role, where it is, whether it is remote, whether the
// company sponsors visas, the pay range and the main technologies.
// Everything is rules over the title, locations and text, so it is fast,
// free to run and easy to check.
package extract

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Level of a role. Unknown titles count as Mid.
const (
	LevelIntern = 1 + iota
	LevelEntry
	LevelMid
	LevelSenior
	LevelStaff
	LevelManager
)

// LevelNames is indexed by level.
var LevelNames = []string{"", "Intern", "Entry level / new grad", "Mid level", "Senior", "Staff / principal", "Manager / exec"}

var (
	reIntern = regexp.MustCompile(`(?i)\bintern(ship)?s?\b|\bco-?op\b|\bsummer (analyst|associate)\b` +
		// the same in German, French, Dutch, Spanish, Portuguese and Italian titles
		`|\bpraktik(um|ant|antin)\b|\bwerkstudent(in)?\b|\bstagiaire?s?\b|\b(afstudeer|meeloop)stage\b|\balternance\b|\bbecari[oa]\b|\bpasant[ei]|\btirocinio\b|\bestagi`)
	reEntry = regexp.MustCompile(`(?i)new ?grad|\bgraduate\b|entry[- ]level|\bjunior\b|\bjr\.?\s|early[- ]career|\buniversity\b|\bcampus\b|apprentice|\bresidency\b|\b(engineer|developer|analyst|scientist) (I|1)\b\s*$|\bassociate (software|engineer|developer|data|product|designer|analyst)` +
		`|\bausbildung\b|\bauszubildende[rn]?\b|\bazubi\b|\btrainee\b|\bberufseinsteiger|\bduales studium\b|\bapprenti(e|ssage)?\b|\bleerling\b`)
	reStaff   = regexp.MustCompile(`(?i)\bstaff\b|\bprincipal\b|\bdistinguished\b|\bfellow\b`)
	reSenior  = regexp.MustCompile(`(?i)\bsenior\b|\bsr\.?\s|\bIII\b|\blead\b`)
	reManager = regexp.MustCompile(`(?i)\bhead of\b|\bdirector\b|\bvp\b|\bvice president\b|\bchief\b|\bc[teofi]o\b|\b(engineering|software|people|general) manager\b|\bmanager, (engineering|software)|\bmanager of\b`)
)

// Level guesses the level from the title and the employment type.
var (
	reNotManager = regexp.MustCompile(`(?i)assistant|chief of staff`)
	reRecruiter  = regexp.MustCompile(`(?i)recruit|sourcer|talent`)
)

func Level(title, employment string) int {
	switch {
	case reIntern.MatchString(title) || strings.Contains(strings.ToLower(employment), "intern"):
		return LevelIntern
	case reManager.MatchString(title) && !reNotManager.MatchString(title):
		return LevelManager
	case reStaff.MatchString(title) && !reNotManager.MatchString(title):
		return LevelStaff
	case reSenior.MatchString(title):
		return LevelSenior
	case reEntry.MatchString(title) && !reRecruiter.MatchString(title): // "University Recruiter" hires new grads
		return LevelEntry
	}
	return LevelMid
}

// Categories, indexed by Category's result.
var CategoryNames = []string{"Other", "Software engineering", "AI / ML", "Data", "Design", "Product", "Sales", "Marketing", "Customer success & support", "Operations & finance", "People & recruiting", "Legal", "Hardware"}

var categoryRules = []struct {
	cat int
	re  *regexp.Regexp
}{
	{10, regexp.MustCompile(`(?i)recruit|talent (acquisition|partner)|sourcer`)},
	{1, regexp.MustCompile(`(?i)growth (software |full[- ]?stack |product )?engineer`)},
	{9, regexp.MustCompile(`(?i)data ?cent(er|re)`)},
	{2, regexp.MustCompile(`(?i)machine learning|\bml\b|\bai\b|\bllm|deep learning|computer vision|\bnlp\b|research (scientist|engineer)|applied scientist|\bgenai\b|inference|model (training|evaluation)`)},
	{3, regexp.MustCompile(`(?i)\b(sales|revenue|revenue operations|rev ?ops) analyst`)},
	{6, regexp.MustCompile(`(?i)\bsales\b|account executive|\b[sb]dr\b|business development|account manager|solutions? (engineer|consultant|architect)|pre-?sales|partnerships?|\bAE\b|revenue|deal desk`)},
	{3, regexp.MustCompile(`(?i)\bdata\b|analytics|\b(business|product|marketing|reporting|insights?|bi|growth|pricing|strategy|supply chain|mis) analyst|\bscientist\b|\bbi\b|business intelligence|statistic`)},
	// design work on hardware, before "design" catches it
	{12, regexp.MustCompile(`(?i)(?:mechanical|electrical|hardware|pcba?|asic|fpga|chip|circuit|rf|analog|silicon|avionics|cad) design|physical design|design verification|\bpcba?\b|\bcad\b|\brtl\b|\basic\b|\bfpga\b`)},
	{4, regexp.MustCompile(`(?i)design|\bux\b|\bui\b|user research|illustrat|creative director`)},
	{5, regexp.MustCompile(`(?i)product manager|product owner|product lead|head of product|product director|director,? product|vp,? product|program manager|\btpm\b|product operations`)},
	{7, regexp.MustCompile(`(?i)marketing|\bgrowth\b|content|\bbrand\b|\bseo\b|communications|\bpr\b|social media|demand gen|community|copywrit|events?\b|lifecycle`)},
	{8, regexp.MustCompile(`(?i)customer|\bsupport\b|\bsuccess\b|implementation|onboarding|technical account|client services|\bcx\b`)},
	{12, regexp.MustCompile(`(?i)hardware|mechanical|electrical|manufacturing|\brf\b|asic|fpga|silicon|technician|robotics hardware|supply chain engineer`)},
	{1, regexp.MustCompile(`(?i)engineer|developer|\bsre\b|devops|software|programmer|firmware|front-?end|back-?end|full[- ]?stack|\bios\b|android|infrastructure|\bqa\b|test automation|security|architect|platform`)},
	{10, regexp.MustCompile(`(?i)recruit|talent|\bpeople\b|\bhr\b|human resources|sourcer|people partner`)},
	{11, regexp.MustCompile(`(?i)legal|counsel|attorney|lawyer|compliance|paralegal|privacy officer`)},
	{9, regexp.MustCompile(`(?i)financ|accounting|accountant|controller|\btax\b|treasury|fp&a|operations|\bops\b|procurement|strategy|executive assistant|office|workplace|payroll|billing|risk|audit|business (operations|analyst)|chief of staff|administrat`)},
}

// Category guesses the kind of role from its title, then its department.
func Category(title, dept string) int {
	for _, s := range []string{title, dept} {
		for _, r := range categoryRules {
			if r.re.MatchString(s) {
				return r.cat
			}
		}
	}
	return 0
}

// Regions, as bits.
const (
	RegionUS = 1 << iota
	RegionCanada
	RegionUK
	RegionEurope
	RegionIndia
	RegionLatAm
	RegionAPAC
	RegionAnywhere // explicitly open to anywhere in the world
)

// RegionNames is indexed by bit position.
var RegionNames = []string{"United States", "Canada", "United Kingdom", "Europe", "India", "Latin America", "Asia-Pacific", "Anywhere"}

func words(s string) *regexp.Regexp { return regexp.MustCompile(`(?i)\b(?:` + s + `)\b`) }

var regionRules = []struct {
	bit int
	re  *regexp.Regexp
}{
	{RegionUS, words(`united states|usa|u\.s\.a?\.?|san francisco|sf bay|bay area|new york|nyc|seattle|austin|boston|chicago|los angeles|denver|boulder|atlanta|miami|washington,? d\.?c\.?|palo alto|mountain view|sunnyvale|san jose|san mateo|menlo park|redwood city|oakland|portland|philadelphia|pittsburgh|salt lake|dallas|houston|phoenix|san diego|minneapolis|detroit|raleigh|durham|nashville|columbus|cincinnati|st\.? louis|kansas city|las vegas|irvine|santa monica|culver city|brooklyn|cambridge, ma|somerville|arlington, va|reston|baltimore|charlotte|tampa|orlando|madison|ann arbor|lehi|provo|scottsdale|tempe|sacramento|hawthorne|el segundo|bellevue|redmond|kirkland|jersey city|hoboken|stamford|princeton|new haven|richmond|herndon|mclean`)},
	{RegionUS, regexp.MustCompile(`(?:^|[\s(,/-])US(?:$|[\s),/-])|(?i)\bU\.S\.(?:A\.)?`)},
	{RegionCanada, words(`canada|toronto|vancouver|montr[eé]al|ottawa|calgary|edmonton|waterloo|kitchener|winnipeg|halifax|quebec`)},
	{RegionCanada, regexp.MustCompile(`, (?:ON|BC|QC|AB|MB|NS)\b`)}, // ", CA" is California
	{RegionUK, words(`united kingdom|uk|u\.k\.|england|scotland|wales|london|manchester|edinburgh|glasgow|bristol|leeds|birmingham|belfast|oxford|cambridge, uk`)},
	{RegionEurope, words(`europe|eu|emea|germany|berlin|munich|m[üu]nchen|hamburg|frankfurt|cologne|france|paris|lyon|netherlands|amsterdam|rotterdam|ireland|dublin|spain|madrid|barcelona|valencia|portugal|lisbon|porto|poland|warsaw|krak[oó]w|wroc[lł]aw|sweden|stockholm|gothenburg|denmark|copenhagen|norway|oslo|finland|helsinki|switzerland|z[üu]rich|geneva|lausanne|italy|milan|rome|austria|vienna|belgium|brussels|czech|prague|romania|bucharest|cluj|greece|athens|estonia|tallinn|latvia|riga|lithuania|vilnius|ukraine|kyiv|hungary|budapest|serbia|belgrade|croatia|zagreb|bulgaria|sofia|luxembourg|slovakia|slovenia|cyprus|malta|iceland`)},
	{RegionIndia, words(`india|bangalore|bengaluru|mumbai|delhi|new delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh|lucknow|visakhapatnam|vizag|thiruvananthapuram|trivandrum|nagpur|bhubaneswar|mysore|mysuru|mangalore|mangaluru|surat|vadodara|kanpur|patna|ranchi|guwahati|dehradun|madurai|vijayawada|bhopal|navi mumbai|thane|gandhinagar|nashik|raipur`)},
	{RegionLatAm, words(`latam|latin america|south america|mexico|m[eé]xico|cdmx|guadalajara|brazil|brasil|s[ãa]o paulo|rio de janeiro|argentina|buenos aires|colombia|bogot[aá]|medell[ií]n|chile|santiago|peru|lima|uruguay|montevideo|costa rica|panama|ecuador|dominican`)},
	{RegionAPAC, words(`apac|asia|singapore|japan|tokyo|osaka|australia|sydney|melbourne|brisbane|perth|korea|seoul|hong kong|china|shanghai|beijing|shenzhen|taiwan|taipei|philippines|manila|indonesia|jakarta|vietnam|ho chi minh|hanoi|malaysia|kuala lumpur|thailand|bangkok|new zealand|auckland|wellington|pakistan|bangladesh|sri lanka|nepal`)},
	{RegionAnywhere, words(`anywhere|worldwide|global|remote[- ]first,? anywhere|work from anywhere|all locations`)},
}

// reState matches a US state code. "DE" and "IN" are also country codes
// (Munich, DE; Delhi, IN), so a state code only counts when the same
// location names no other region.
var reState = regexp.MustCompile(`, (?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b`)

// A city followed by a US state ("Vienna, VA", "Dublin, Ohio") or a Canadian
// province ("London, ON") is in that country, whatever foreign city shares its
// name. The city is at most three words, so "Paris and San Francisco, CA"
// keeps Paris. "DE" and "IN" are left out: they are also country codes.
const city = `(?:\p{Lu}[\p{L}.'-]* ){0,2}\p{Lu}[\p{L}.'-]*` // capitalised words, so "or", "and" and "-" end it

var (
	reStateSure = regexp.MustCompile(city + `, (?:(?:AL|AK|AZ|AR|CA|CO|CT|FL|GA|HI|ID|IL|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b|(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\b)|\bUS-[A-Z]{2}-` + city)
	reProvince  = regexp.MustCompile(city + `, (?:ON|BC|QC|AB|MB|NS|Ontario|British Columbia|Quebec|Québec|Alberta|Manitoba|Nova Scotia)\b`)
	// place names that hold another place's name
	reNotCountry = regexp.MustCompile(`(?i)\bnew (?:mexico|south wales|england)\b|\bporto alegre\b`)
	reNotWorld   = regexp.MustCompile(`(?i)north america|americas|global offices?|\b(?:in|across) (?:the )?(?:state|country)`)
	notCountry   = map[string]string{"new mexico": "United States", "new england": "United States", "new south wales": "Australia", "porto alegre": "Brazil"}
	// a Canadian city before ", CA" means Canada, not California ("Toronto, CA")
	reCanadaCity = regexp.MustCompile(`(?i)\b(?:toronto|vancouver|montr[eé]al|ottawa|calgary|edmonton|waterloo|kitchener|winnipeg|halifax|quebec)\b`)
)

// placeOnly takes US and Canadian cities out of a location and says which of
// the two countries it named, so the rest is read for other places.
func placeOnly(l string) (rest string, us, ca bool) {
	l = reStateSure.ReplaceAllStringFunc(l, func(s string) string {
		if strings.HasSuffix(s, ", CA") && reCanadaCity.MatchString(s) {
			ca = true
			return " "
		}
		us = true
		return " "
	})
	l = reProvince.ReplaceAllStringFunc(l, func(string) string { ca = true; return " " })
	l = reNotCountry.ReplaceAllStringFunc(l, func(s string) string { return notCountry[strings.ToLower(s)] })
	return l, us, ca
}

// Regions returns the region bits mentioned by a job's locations.
func Regions(locations []string) int {
	mask := 0
	for _, l := range locations {
		l, us, ca := placeOnly(l)
		if us {
			mask |= RegionUS
		}
		if ca {
			mask |= RegionCanada
		}
		m := 0
		for _, r := range regionRules {
			if r.re.MatchString(l) {
				m |= r.bit
			}
		}
		if m == 0 && !us && !ca && reState.MatchString(l) {
			m = RegionUS
		}
		// "U.S. Anywhere", "Remote - USA, All locations", "Global - North America"
		// are anywhere in one place, not anywhere in the world
		if m&RegionAnywhere != 0 && (us || ca || m&^RegionAnywhere != 0 || reNotWorld.MatchString(l)) {
			m &^= RegionAnywhere
		}
		mask |= m
	}
	return mask
}

// reWorldwide is a location that says the job can be done from anywhere,
// which also makes it remote. "Global" and "All locations" do not say that.
var reWorldwide = regexp.MustCompile(`(?i)\b(?:anywhere|worldwide)\b`)

// Worldwide settles RegionAnywhere against whether the job is remote. A
// location that says "anywhere" or "worldwide" makes the job remote (unless
// it is hybrid or on-site); a job that is not remote is not open worldwide,
// whatever "Global" or "All locations" in its location meant.
func Worldwide(regions int, remote bool, locations []string) (int, bool) {
	if regions&RegionAnywhere == 0 {
		return regions, remote
	}
	if !remote {
		for _, l := range locations {
			if reWorldwide.MatchString(l) && !reNotWorld.MatchString(l) && !reHybrid.MatchString(l) && !reOnsite.MatchString(l) {
				remote = true
				break
			}
		}
	}
	if !remote {
		regions &^= RegionAnywhere
	}
	return regions, remote
}

var (
	reRemote      = regexp.MustCompile(`(?i)\bremote\b|work from home|\bwfh\b|distributed`)
	reHybrid      = regexp.MustCompile(`(?i)\bhybrid\b`)
	reRemoteTitle = regexp.MustCompile(`(?i)\bremote\b|work from home|\bwfh\b`)
	reOnsite      = regexp.MustCompile(`(?i)\bon-?site\b|in[- ]office`)
)

// Remote reports whether a job is remote: the provider says so, or the title
// or a location says remote (and it is not described as hybrid).
func Remote(flag bool, title string, locations []string) bool {
	if flag {
		return true
	}
	// "Distributed Systems" in a title is not a workplace
	if reRemoteTitle.MatchString(title) && !reHybrid.MatchString(title) && !reOnsite.MatchString(title) {
		return true
	}
	for _, s := range locations {
		if reRemote.MatchString(s) && !reHybrid.MatchString(s) && !reOnsite.MatchString(s) {
			return true
		}
	}
	return false
}

// Visa answers.
const (
	VisaUnknown = 0
	VisaYes     = 1
	VisaNo      = 2
)

var (
	reVisaNo = regexp.MustCompile(`(?i)(?:not|unable to|cannot|can't|can ?not|won't|will not|do not|does not|don't|are not able to|is not able to|no longer|isn't able to)\s+(?:\w+\s+){0,4}sponsor|no (?:visa |immigration |employment |work )?sponsorship|sponsorship (?:is |will )?(?:not|unavailable)|without (?:the need for |requiring |needing )?(?:current or future |future |any |visa |employer |company )*(?:visa |immigration |employment )?sponsorship|not (?:eligible|available) for (?:visa |immigration )?sponsorship|(?:visa|immigration) sponsorship (?:is )?not (?:available|offered|provided|possible)`)
	// phrases that contain "not ... sponsor" but do not refuse it
	reVisaNeutral = regexp.MustCompile(`(?i)whether or not|with or without|regardless of|do not worry|don't worry|not required to|even if you (?:need|require)|if you (?:need|require|will need)[^.]{0,40}sponsor[^.]{0,40}(?:we|let us|please)`)
	reVisaYes     = regexp.MustCompile(`(?i)(?:visa|immigration|h-?1b|work permit|relocation and visa|employment) (?:sponsorship|support|assistance|transfer)s? (?:is |are |will be )?(?:available|offered|provided|possible|included|considered)|(?:we|company|employer) (?:can|will|do|does|are able to|is able to|are happy to|is happy to|are open to|offer to) (?:\w+\s+){0,2}sponsor(?:U\.S\.|[^.]){0,60}(?:visa|h-?1b|work (?:permit|authori[sz]ation)|immigration|green card)|(?:offer|offers|provide|provides|including|include|includes|with|plus) (?:\w+\s+){0,3}(?:visa|immigration|h-?1b) (?:sponsorship|support|assistance)|sponsorship (?:is )?available|open to sponsoring|willing to sponsor|h-?1b (?:sponsorship|transfers?) (?:welcome|available|supported)`)
)

// Visa reads whether the posting says the company sponsors work visas.
// "No" wins over "yes": many postings say both, e.g. a benefits boilerplate
// and then "we cannot sponsor for this role".
func Visa(text string) int {
	// cheap check first: the regexes are slow over thousands of long postings
	low := strings.ToLower(text)
	if !strings.Contains(low, "sponsor") && !strings.Contains(low, "to work") && !strings.Contains(low, "visa") && !strings.Contains(low, "h-1b") && !strings.Contains(low, "h1b") {
		return VisaUnknown
	}
	if reVisaNo.MatchString(reVisaNeutral.ReplaceAllString(text, " ")) {
		return VisaNo
	}
	if reVisaYes.MatchString(text) {
		return VisaYes
	}
	return VisaUnknown
}

// Pay is a salary range turned into US dollars a year, for filtering, with
// the original text kept for display.
type Pay struct {
	MinUSD, MaxUSD int // whole dollars a year
	Text           string
	BareDollar     bool // written as "$" with no country: USD, CAD, MXN, AUD...?
}

// rough rates to compare pay across currencies; display keeps the original.
var toUSD = map[string]float64{"USD": 1, "CAD": 0.73, "GBP": 1.27, "EUR": 1.08, "AUD": 0.66, "NZD": 0.6, "SGD": 0.74, "INR": 0.012, "CHF": 1.12, "SEK": 0.095, "NOK": 0.094, "DKK": 0.145, "PLN": 0.25, "JPY": 0.0067, "BRL": 0.18, "MXN": 0.055, "ILS": 0.27, "HKD": 0.128}

var perYear = map[string]float64{"year": 1, "month": 12, "week": 52, "day": 260, "hour": 2080}

var symbols = map[string]string{"$": "USD", "US$": "USD", "USD": "USD", "£": "GBP", "GBP": "GBP", "€": "EUR", "EUR": "EUR", "CA$": "CAD", "C$": "CAD", "CAD": "CAD", "A$": "AUD", "AUD": "AUD", "S$": "SGD", "SGD": "SGD", "₹": "INR", "INR": "INR", "CHF": "CHF"}

const money = `(US\$|CA\$|C\$|A\$|S\$|USD|CAD|GBP|EUR|AUD|SGD|INR|CHF|\$|£|€|₹)\s?(\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?`

var (
	rePayRange    = regexp.MustCompile(money + `\s*(?:[-–—]|to)\s*` + `(US\$|CA\$|C\$|A\$|S\$|USD|CAD|GBP|EUR|AUD|SGD|INR|CHF|\$|£|€|₹)?\s?(\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?` + `(?:\s*(USD|CAD|GBP|EUR|AUD|SGD))?([^\n$£€₹]{0,30})`)
	reHourly      = regexp.MustCompile(`(?i)/\s?h(ou)?r|per hour|hourly|an hour`)
	reMonthly     = regexp.MustCompile(`(?i)/\s?mo(nth)?\b|per month|monthly|a month`)
	reMillion     = regexp.MustCompile(`(?i)^\s*(m\b|mm\b|million|billion|bn\b|b\b)`)
	reExplicitUSD = regexp.MustCompile(`US\$|\bUSD\b|U\.S\. dollars|US dollars`)
)

func amount(num, k string) float64 {
	v, err := strconv.ParseFloat(strings.ReplaceAll(num, ",", ""), 64)
	if err != nil {
		return 0
	}
	if k != "" {
		v *= 1000
	}
	return v
}

// PayFromText finds pay ranges written in a posting, as US pay-transparency
// laws require ("$150,000 - $190,000", "$45/hr - $60/hr", "£70k–£90k").
// When a posting lists several zones, the range covers all of them.
func PayFromText(text string) *Pay {
	if !strings.ContainsAny(text, "$£€₹") && !strings.Contains(text, "USD") && !strings.Contains(text, "CAD") &&
		!strings.Contains(text, "GBP") && !strings.Contains(text, "EUR") && !strings.Contains(text, "INR") && !strings.Contains(text, "CHF") {
		return nil
	}
	var lo, hi float64
	var cur, interval string
	for _, m := range rePayRange.FindAllStringSubmatch(text, 20) {
		c := symbols[strings.ToUpper(m[1])]
		if m[1] == "$" || strings.HasSuffix(m[1], "$") {
			c = symbols[m[1]]
		}
		if m[7] != "" {
			c = m[7]
		}
		a, b := amount(m[2], m[3]), amount(m[5], m[6])
		if m[3] != "" && m[6] == "" && b < 1000 { // "$150k - 190k" style: k on the first only
			b *= 1000
		}
		if m[6] != "" && m[3] == "" && a < 1000 {
			a *= 1000
		}
		tail := m[8]
		if reMillion.MatchString(tail) || a <= 0 || b < a {
			continue
		}
		iv := "year"
		switch {
		case reHourly.MatchString(m[0]):
			iv = "hour"
		case reMonthly.MatchString(m[0]):
			iv = "month"
		}
		// plausibility per interval
		ok := false
		switch iv {
		case "hour":
			ok = a >= 7 && b <= 1000
		case "month":
			ok = a >= 500 && b <= 100000
		default:
			ok = a >= 15000 && b <= 3000000
		}
		if c == "INR" {
			ok = a >= 100000 // lakhs a year
		}
		if !ok || b > a*4 {
			continue
		}
		if cur == "" {
			cur, interval, lo, hi = c, iv, a, b
			continue
		}
		if c != cur || iv != interval {
			continue
		}
		lo, hi = math.Min(lo, a), math.Max(hi, b)
	}
	if cur == "" {
		return nil
	}
	p := MakePay(lo, hi, cur, interval)
	if p != nil && cur == "USD" && !reExplicitUSD.MatchString(text) {
		p.BareDollar = true
	}
	return p
}

// MakePay builds a Pay from a range in any currency and interval.
func MakePay(lo, hi float64, currency, interval string) *Pay {
	rate, ok := toUSD[strings.ToUpper(currency)]
	if !ok || hi <= 0 {
		return nil
	}
	if lo <= 0 || lo > hi {
		lo = hi
	}
	if hi > lo*5 { // "$12 – $1,234": a template placeholder, not a range
		return nil
	}
	if interval == "month" && hi*rate > 30000 { // a yearly figure labelled monthly
		return nil
	}
	mult := perYear[interval]
	if mult == 0 {
		mult = 1
	}
	p := &Pay{
		MinUSD: int(math.Round(lo * mult * rate)),
		MaxUSD: int(math.Round(hi * mult * rate)),
		Text:   format(lo, currency, interval) + " – " + format(hi, currency, interval),
	}
	if lo == hi {
		p.Text = format(hi, currency, interval)
	}
	floor := 8000
	if currency == "INR" {
		floor = 2500 // ₹2-3 LPA fresher salaries are real salaries
	}
	if p.MaxUSD < floor || p.MaxUSD > 1000000 { // not a salary
		return nil
	}
	return p
}

func format(v float64, currency, interval string) string {
	sym := map[string]string{"USD": "$", "GBP": "£", "EUR": "€", "CAD": "CA$", "AUD": "A$", "SGD": "S$", "INR": "₹"}[currency]
	if sym == "" {
		sym = currency + " "
	}
	switch interval {
	case "hour":
		return sym + strconv.FormatFloat(v, 'f', -1, 64) + "/hr"
	case "year":
		if v >= 1000 {
			return sym + strconv.Itoa(int(math.Round(v/1000))) + "k"
		}
	}
	s := sym + strconv.Itoa(int(math.Round(v)))
	if interval != "year" {
		s += "/" + map[string]string{"month": "mo", "week": "wk", "day": "day"}[interval]
	}
	return s
}

// Tech is one technology a job seeker can filter on.
type Tech struct {
	Label string
	re    *regexp.Regexp
	hints []string // lowercase; the regex runs only if the text contains one
}

func t(label, pattern string, hints ...string) Tech {
	return Tech{label, regexp.MustCompile(`(?:^|[^A-Za-z0-9_+#.])(?:` + pattern + `)(?:$|[^A-Za-z0-9_+#])`), hintsFor(label, hints)}
}

// ctx is for words that are only a technology in context, e.g. in a list.
// The pattern carries its own boundaries.
func ctx(label, pattern string, hints ...string) Tech {
	return Tech{label, regexp.MustCompile(pattern), hintsFor(label, hints)}
}

func hintsFor(label string, hints []string) []string {
	if len(hints) == 0 {
		return []string{strings.ToLower(label)}
	}
	return hints
}

// Techs is the list of technologies tagged on jobs. Patterns are case
// sensitive where the word is also an English word (Go, Rust, Swift, Spark).
var Techs = []Tech{
	t("Python", `[Pp]ython`), ctx("Go", `\b[Gg]olang\b|\bGo(?:/[A-Z]| and [A-Z]| or [A-Z]|, [A-Z])|(?:, |/| and | or | in )Go(?:[\s,.;)/]|$)`, "golang", "go"),
	t("TypeScript", `[Tt]ype[Ss]cript`), t("JavaScript", `[Jj]ava[Ss]cript`), t("Java", `Java`),
	t("Kotlin", `Kotlin`), t("Swift", `Swift(?:UI)?(?: and| or|,|/)|(?:iOS|Objective-C)[^.\n]{0,30}Swift`, "swift"), t("Rust", `Rust`),
	t("C++", `C\+\+`), t("C#", `C#|\.NET`, "c#", ".net"), t("Ruby", `Ruby`), t("Rails", `Rails`), t("PHP", `PHP`),
	t("Scala", `Scala`), t("Elixir", `Elixir`), ctx("React", `\bReact(?:\.js|JS| Native)\b|\bReact(?:,|/| and [A-Z]| or [A-Z])|(?:, |/| and | or |with |using |in )React\b`, "react"), t("Next.js", `Next\.js|NextJS`, "next.js", "nextjs"),
	t("Vue", `Vue(?:\.js)?`, "vue"), t("Angular", `Angular`), t("Node.js", `Node(?:\.js|JS)`, "node"), t("Django", `Django`),
	t("FastAPI", `FastAPI`), ctx("Spring", `\bSpring (?:Boot|Framework|MVC|Cloud|Batch)\b|\b(?:Java|Kotlin)(?: and | or |/|, )Spring\b`, "spring"), t("GraphQL", `GraphQL`),
	t("AWS", `AWS|Amazon Web Services`, "aws", "amazon web"), t("GCP", `GCP|Google Cloud`, "gcp", "google cloud"), t("Azure", `Azure`),
	t("Kubernetes", `[Kk]ubernetes|K8s|k8s`, "kubernetes", "k8s"), t("Docker", `Docker`), t("Terraform", `Terraform`),
	t("PostgreSQL", `PostgreSQL|Postgres`, "postgres"), t("MySQL", `MySQL`), t("MongoDB", `MongoDB|Mongo`, "mongo"), t("Redis", `Redis`),
	t("Kafka", `Kafka`), t("Spark", `Spark|PySpark`, "spark"), t("Snowflake", `Snowflake`), t("dbt", `dbt`),
	t("Airflow", `Airflow`), t("SQL", `SQL`), t("PyTorch", `PyTorch|Pytorch`), t("TensorFlow", `TensorFlow|Tensorflow`),
	t("LLMs", `LLMs?|large language models?`, "llm", "language model"), t("Figma", `Figma`), t("Salesforce", `Salesforce`),
	t("HubSpot", `HubSpot|Hubspot`), t("Tableau", `Tableau`), t("Looker", `Looker`),
	ctx("Excel", `(?:MS|Microsoft|Advanced|in|with|of|using|and|or|,|/) ?Excel\b|\bExcel(?:,| and| or| ?/| \(|\)| skills| spreadsheets?| models?| proficiency| formulas| macros|\.|$)`, "excel"), t("Power BI", `Power ?BI|PowerBI`, "power bi", "powerbi"),
	t("PowerPoint", `Power[Pp]oint|PPT`, "powerpoint", "ppt"), t("Google Sheets", `Google Sheets`, "google sheets"),
	ctx("R", `(?:Python|SQL|SAS|Stata)(?:,| or| and|/) ?R\b|\bR(?:,| or| and|/) ?(?:Python|SQL|SAS|Stata)\b|\bR programming\b|\bin R(?:[\s,.;)]|$)`, "r"),
	t("SAS", `SAS`), t("Alteryx", `Alteryx`), t("Statistics", `[Ss]tatistics|[Ss]tatistical analysis`, "statistic"),
	t("A/B testing", `A/B test(?:s|ing)?|[Ee]xperimentation (?:platforms?|design|frameworks?)`, "a/b", "experimentation"), t("Jira", `Jira|JIRA`),
}

// TechTags returns the labels of the technologies a posting mentions.
func TechTags(text string) []string {
	var out []string
	low := strings.ToLower(text)
	for _, tc := range Techs {
		hit := false
		for _, h := range tc.hints {
			if strings.Contains(low, h) {
				hit = true
				break
			}
		}
		if hit && tc.re.MatchString(text) {
			out = append(out, tc.Label)
		}
	}
	return out
}

var (
	num            = `(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)`
	reYears        = regexp.MustCompile(`(?i)\b` + num + `\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)['’]?\s+(?:of\s+)?(?:[\w/&,-]+\s+){0,4}?(?:experience\b|exp\b)`)
	reExpAt        = regexp.MustCompile(`(?i)\bexperience(?: required| needed)?\s*[:–-]\s*` + num + `\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)\b`)
	reNotBar       = regexp.MustCompile(`(?i)\b(?:ago|next|over the|contract|our|we|we've|company|industry|serving|history|founded)\b`)
	reNotBarBefore = regexp.MustCompile(`(?i)\b(?:over the (?:next|last|past)|next|in the (?:next|last|past)|for (?:the )?(?:last|past)|a)\s+$`)
	reFresher      = regexp.MustCompile(`(?i)\bfreshers?\b|recent(?:ly)? graduat|new grads?\b|no (?:prior |previous )?(?:work )?experience (?:is )?(?:required|necessary|needed)|entry[- ]level`)
	reNegated      = regexp.MustCompile(`(?i)\b(?:not|n't|no longer)\s+(?:\w+\s+){0,3}$`)
	reAbout        = regexp.MustCompile(`(?i)\b(?:mentor|manag|lead|coach|supervis)\w*\s+(?:\w+\s+){0,3}$`)
	numWords       = map[string]int{"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
)

// Experience returns the years of experience a posting asks for, or -1 if
// it does not say. When it names several ("3+ years in data, 1+ year of
// dbt") the largest is the real bar, so that is what is returned.
func Experience(text string) int {
	low := strings.ToLower(text)
	if !strings.Contains(low, "year") && !strings.Contains(low, "yr") {
		return -1
	}
	most := -1
	ms := append(reYears.FindAllStringSubmatchIndex(text, 20), reExpAt.FindAllStringSubmatchIndex(text, 5)...)
	for _, m := range ms {
		// "founded 10 years ago", "a 1 year contract", "over the next 2 years
		// you will gain experience": a number of years, but not the bar
		if reNotBar.MatchString(text[m[0]:m[1]]) || reNotBarBefore.MatchString(text[max(0, m[0]-20):m[0]]) {
			continue
		}
		g := text[m[2]:m[3]]
		n, ok := numWords[strings.ToLower(g)]
		if !ok {
			var err error
			if n, err = strconv.Atoi(g); err != nil {
				continue
			}
		}
		if n >= 15 { // asks this high are company boilerplate, not a hiring bar
			continue
		}
		if n > most {
			most = n
		}
	}
	return most
}

var (
	// jobs that need a professional licence, whatever experience they ask for
	reLicensed     = regexp.MustCompile(`(?i)\blicen[cs]ed\b|\bmd ?/ ?do\b|\bregistered nurse\b|\bnurse practitioner\b|\bphysicians? assistant\b`)
	reLicensedAbbr = regexp.MustCompile(`\b(?:RN|LPN|LVN|CRNA|NP ?/ ?PA|PA ?/ ?NP)\b`)
	reProfession   = regexp.MustCompile(`(?i)\b(?:physician|doctor|nurse|midwife|veterinarian|pharmacist|psychologist|optometrist|podiatrist|attorney|lawyer|solicitor|counsel|\w*(?:psychiatrist|dentist|dontist|surgeon)|(?:gynecolog|dermatolog|cardiolog|radiolog|neurolog|oncolog|immunolog|urolog|an(?:a)?esthesiolog)ist|dental hygienist|(?:physical|occupational|speech)[ /-](?:language[ /-])?(?:therapist|pathologist))\b`)
	// "Physician Recruiter", "Trainee Solicitor": near the profession, or the way into it
	reNearProfession = regexp.MustCompile(`(?i)\b(?:trainee|paralegal|recruiter|scribe|receptionist|secretary|liaison|scheduler|sales|account|software|engineer|marketing)\b`)
	reDoctorate      = regexp.MustCompile(`(?i)\bph\.? ?d\b|\bpost-?doc|\bdoctoral\b|\bdoctorat\b`)
	reLesserDegree   = regexp.MustCompile(`(?i)\b(?:b\.?s|m\.?s|msc|bsc)\b|\b(?:master|bachelor)`)
)

// NeedsCredential reports whether a job title names work that takes a
// professional licence or a doctorate. "No experience needed" on such a job
// is said to people who already hold one, not to freshers in general.
func NeedsCredential(level int, title string) bool {
	if reDoctorate.MatchString(title) && !reLesserDegree.MatchString(title) {
		return true
	}
	if level == LevelIntern { // "Legal Intern, General Counsel"
		return false
	}
	return reLicensed.MatchString(title) || reLicensedAbbr.MatchString(title) ||
		reProfession.MatchString(title) && !reNearProfession.MatchString(title)
}

// Fresher reports whether someone with no full-time experience can apply:
// an intern or entry-level title, a posting that asks for at most one year,
// or one that says freshers or new grads are welcome without asking for more.
func Fresher(level, years int, text string) bool {
	if level == LevelIntern {
		return true
	}
	if years >= 2 || level >= LevelSenior { // what the posting asks for beats the title
		return false
	}
	if level == LevelEntry || years >= 0 {
		return true
	}
	for _, loc := range reFresher.FindAllStringIndex(text, 5) {
		before := text[max(0, loc[0]-40):loc[0]]
		if !reNegated.MatchString(before) && !reAbout.MatchString(before) { // "this is not an entry-level role", "you'll mentor new grads"
			return true
		}
	}
	return false
}
