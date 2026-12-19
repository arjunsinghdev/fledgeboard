package extract

import "regexp"

// Country is one country a job can be in.
type Country struct {
	Name   string
	Region int // region bits whose remote jobs are open to it
	re     *regexp.Regexp
}

// Countries is indexed by the numbers Countries() returns; append only, the
// site stores these numbers.
var Countries = []Country{
	{"United States", RegionUS, nil},
	{"Canada", RegionCanada, nil},
	{"United Kingdom", RegionUK | RegionEurope, nil},
	{"India", RegionIndia | RegionAPAC, nil},
	{"Germany", RegionEurope, words(`germany|deutschland|berlin|munich|m[üu]nchen|hamburg|frankfurt|cologne|k[öo]ln|stuttgart|d[üu]sseldorf|leipzig|dresden|karlsruhe|nuremberg|n[üu]rnberg`)},
	{"France", RegionEurope, words(`france|paris|lyon|marseille|toulouse|lille|nantes|bordeaux|nice|sophia antipolis`)},
	{"Netherlands", RegionEurope, words(`netherlands|amsterdam|rotterdam|the hague|utrecht|eindhoven|delft`)},
	{"Ireland", RegionEurope, words(`ireland|dublin|cork|galway|limerick`)},
	{"Spain", RegionEurope, words(`spain|espa[ñn]a|madrid|barcelona|valencia|seville|sevilla|malaga|m[áa]laga|bilbao`)},
	{"Portugal", RegionEurope, words(`portugal|lisbon|lisboa|porto|braga|coimbra`)},
	{"Poland", RegionEurope, words(`poland|polska|warsaw|warszawa|krak[oó]w|wroc[lł]aw|gda[nń]sk|pozna[nń]|[lł][oó]d[zź]`)},
	{"Sweden", RegionEurope, words(`sweden|stockholm|gothenburg|g[öo]teborg|malm[öo]|uppsala`)},
	{"Denmark", RegionEurope, words(`denmark|copenhagen|k[øo]benhavn|aarhus`)},
	{"Norway", RegionEurope, words(`norway|oslo|bergen|trondheim`)},
	{"Finland", RegionEurope, words(`finland|helsinki|espoo|tampere|oulu`)},
	{"Switzerland", RegionEurope, words(`switzerland|z[üu]rich|geneva|gen[eè]ve|lausanne|basel|bern|zug`)},
	{"Italy", RegionEurope, words(`italy|italia|milan|milano|rome|roma|turin|torino|bologna|florence|naples`)},
	{"Austria", RegionEurope, words(`austria|vienna|wien|graz|linz`)},
	{"Belgium", RegionEurope, words(`belgium|brussels|bruxelles|antwerp|ghent|gent|leuven`)},
	{"Czechia", RegionEurope, words(`czech republic|czechia|prague|praha|brno`)},
	{"Romania", RegionEurope, words(`romania|bucharest|cluj|cluj-napoca|iasi|ia[șs]i|timi[șs]oara`)},
	{"Greece", RegionEurope, words(`greece|athens|thessaloniki`)},
	{"Estonia", RegionEurope, words(`estonia|tallinn|tartu`)},
	{"Lithuania", RegionEurope, words(`lithuania|vilnius|kaunas`)},
	{"Ukraine", RegionEurope, words(`ukraine|kyiv|kiev|lviv|kharkiv|odesa`)},
	{"Hungary", RegionEurope, words(`hungary|budapest`)},
	{"Serbia", RegionEurope, words(`serbia|belgrade|novi sad`)},
	{"Mexico", RegionLatAm, words(`mexico|m[eé]xico|cdmx|guadalajara|monterrey`)},
	{"Brazil", RegionLatAm, words(`brazil|brasil|s[ãa]o paulo|rio de janeiro|belo horizonte|florian[óo]polis|curitiba`)},
	{"Argentina", RegionLatAm, words(`argentina|buenos aires|c[óo]rdoba`)},
	{"Colombia", RegionLatAm, words(`colombia|bogot[aá]|medell[ií]n`)},
	{"Chile", RegionLatAm, words(`chile|santiago`)},
	{"Singapore", RegionAPAC, words(`singapore`)},
	{"Japan", RegionAPAC, words(`japan|tokyo|osaka|kyoto|fukuoka`)},
	{"Australia", RegionAPAC, words(`australia|sydney|melbourne|brisbane|perth|adelaide|canberra`)},
	{"New Zealand", RegionAPAC, words(`new zealand|auckland|wellington|christchurch`)},
	{"South Korea", RegionAPAC, words(`south korea|korea|seoul|busan`)},
	{"China", RegionAPAC, words(`china|shanghai|beijing|shenzhen|hangzhou|guangzhou`)},
	{"Hong Kong", RegionAPAC, words(`hong kong`)},
	{"Taiwan", RegionAPAC, words(`taiwan|taipei`)},
	{"Philippines", RegionAPAC, words(`philippines|manila|cebu|makati|taguig`)},
	{"Indonesia", RegionAPAC, words(`indonesia|jakarta|bali`)},
	{"Vietnam", RegionAPAC, words(`vietnam|viet nam|ho chi minh|hanoi`)},
	{"Malaysia", RegionAPAC, words(`malaysia|kuala lumpur|penang`)},
	{"Pakistan", RegionAPAC, words(`pakistan|karachi|lahore|islamabad`)},
	{"Bangladesh", RegionAPAC, words(`bangladesh|dhaka`)},
	{"Sri Lanka", RegionAPAC, words(`sri lanka|colombo`)},
	{"Israel", 0, words(`israel|tel aviv|tel-aviv|jerusalem|haifa|herzliya`)},
	{"United Arab Emirates", 0, words(`united arab emirates|uae|dubai|abu dhabi`)},
	{"Saudi Arabia", 0, words(`saudi arabia|riyadh|jeddah`)},
	{"Turkey", 0, words(`turkey|t[üu]rkiye|istanbul|ankara`)},
	{"Egypt", 0, words(`egypt|cairo`)},
	{"Nigeria", 0, words(`nigeria|lagos|abuja`)},
	{"Kenya", 0, words(`kenya|nairobi`)},
	{"South Africa", 0, words(`south africa|cape town|johannesburg|durban`)},
}

// CountryRegions lists Countries' region bits, for the dataset.
var CountryRegions = func() []int {
	out := make([]int, len(Countries))
	for i, c := range Countries {
		out[i] = c.Region
	}
	return out
}()

// CountryNames lists Countries' names, for the dataset.
var CountryNames = func() []string {
	out := make([]string, len(Countries))
	for i, c := range Countries {
		out[i] = c.Name
	}
	return out
}()

// whole-country regions: a location that names one of these regions is that country
var regionCountry = map[int]int{RegionUS: 0, RegionCanada: 1, RegionUK: 2, RegionIndia: 3}

// JobCountries returns the countries a job's locations name, as indexes into
// Countries, each once.
func JobCountries(locations []string) []int {
	seen := map[int]bool{}
	out := []int{}
	add := func(i int) {
		if !seen[i] {
			seen[i] = true
			out = append(out, i)
		}
	}
	for _, l := range locations {
		r := Regions([]string{l})
		for bit, i := range regionCountry {
			if r&bit != 0 {
				add(i)
			}
		}
		// a US or Canadian city that shares a foreign city's name
		l = reProvince.ReplaceAllString(reStateSure.ReplaceAllString(l, " "), " ")
		l = reNotCountry.ReplaceAllString(l, "")
		for i, c := range Countries {
			if c.re != nil && c.re.MatchString(l) {
				add(i)
			}
		}
	}
	// map iteration order is random; keep the output stable
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j] < out[j-1]; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}
