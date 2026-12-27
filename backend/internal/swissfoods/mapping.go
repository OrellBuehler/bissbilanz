package swissfoods

import (
	"cmp"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// nutrientCodes are the component codes of the database for the app's nutrient
// keys, pinned by tests/fixtures/swiss-foods/nutrient-map.json.
var nutrientCodes = []struct{ key, code string }{
	{"saturatedFat", "FASAT"},
	{"monounsaturatedFat", "FAMS"},
	{"polyunsaturatedFat", "FAPU"},
	{"cholesterol", "CHORL"},
	{"sugar", "SUGAR"},
	{"starch", "STARCH"},
	{"salt", "NACL"},
	{"alcohol", "ALC"},
	{"water", "WATER"},
	// Vitamin A as retinol activity equivalents (RAE), not RE.
	{"vitaminA", "VITARAE"},
	{"vitaminB1", "THIA"},
	{"vitaminB2", "RIBF"},
	{"vitaminB6", "VITB6"},
	{"vitaminB12", "VITB12"},
	// Niacin itself, not niacin equivalents (NIAEQ).
	{"vitaminB3", "NIA"},
	{"vitaminB9", "FOL"},
	{"vitaminB5", "PANTAC"},
	{"vitaminC", "VITC"},
	{"vitaminD", "VITD"},
	{"vitaminE", "VITE"},
	{"potassium", "K"},
	{"sodium", "NA"},
	{"chloride", "CLD"},
	{"calcium", "CA"},
	{"magnesium", "MG"},
	{"phosphorus", "P"},
	{"iron", "FE"},
	{"iodine", "ID"},
	{"zinc", "ZN"},
	{"selenium", "SE"},
}

// ExtendedKeys are the extended nutrients a Swiss record can fill in.
var ExtendedKeys = func() []string {
	var keys []string
	for _, n := range nutrientCodes {
		keys = append(keys, n.key)
	}
	return append(keys, "omega3", "omega6")
}()

const (
	kjCode     = "ENERCJ"
	omega6Code = "F18:2CN6"
	kjPerKcal  = 4.184
)

// Omega-3 is alpha-linolenic acid plus EPA plus DHA.
var omega3Codes = []string{"F18:3CN3", "F20:5CN3", "F22:6CN3"}

// Value types for "less than x" and traces; both count as 0.
var (
	belowLimitCodes = []string{"LT", "BL", "BLX"}
	traceCodes      = []string{"TR", "BQ"}
)

var unitByKey = func() map[string]string {
	units := map[string]string{}
	for _, n := range nutrients.All {
		units[n.Key] = n.Unit
	}
	return units
}()

func round(value float64, places int) float64 {
	factor := math.Pow(10, float64(places))
	return js.Round(value*factor) / factor
}

func field(o *js.Object, key string) any {
	v, _ := o.Lookup(key)
	return v
}

// issues collects what of an answer does not have the expected shape.
type issues []string

func (i *issues) add(path, code string) {
	if path == "" {
		path = "(root)"
	}
	*i = append(*i, path+": "+code)
}

func (i *issues) object(v any, path string) (*js.Object, bool) {
	o, ok := v.(*js.Object)
	if !ok {
		i.add(path, "invalid_type")
	}
	return o, ok
}

func (i *issues) integer(o *js.Object, key, path string) float64 {
	f, ok := field(o, key).(float64)
	switch {
	case !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f):
		i.add(path+key, "invalid_type")
	case !js.IsSafeInteger(f) && f > 0:
		i.add(path+key, "too_big")
	case !js.IsSafeInteger(f):
		i.add(path+key, "too_small")
	}
	return f
}

// text is a required string of at least one character; trim before the length.
func (i *issues) text(o *js.Object, key, path string, trim bool) string {
	s, ok := field(o, key).(string)
	if !ok {
		i.add(path+key, "invalid_type")
		return ""
	}
	if trim {
		s = js.Trim(s)
	}
	if s == "" {
		i.add(path+key, "too_small")
	}
	return s
}

// flag is a boolean that may be missing or null.
func (i *issues) flag(o *js.Object, key, path string) *bool {
	switch v := field(o, key).(type) {
	case nil:
	case bool:
		return &v
	default:
		i.add(path+key, "invalid_type")
	}
	return nil
}

func nullishString(v any) (string, bool) {
	if v == nil {
		return "", true
	}
	s, ok := v.(string)
	return s, ok
}

type swissValue struct {
	amount float64
	unit   string
	known  bool
}

// valueOf reads one value of a record: a number, 0 for "<x" and traces, or
// unknown. false for a row that cannot be read.
func valueOf(raw any) (string, swissValue, bool) {
	var none swissValue
	row, ok := raw.(*js.Object)
	if !ok {
		return "", none, false
	}
	var amount *float64
	switch v := field(row, "value").(type) {
	case nil:
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return "", none, false
		}
		amount = &v
	default:
		return "", none, false
	}
	valueType, ok := nullishString(field(row, "valueTypeCode"))
	if !ok {
		return "", none, false
	}
	component, ok := field(row, "component").(*js.Object)
	if !ok {
		return "", none, false
	}
	code, ok := field(component, "code").(string)
	if !ok {
		return "", none, false
	}
	var unit string
	if v := field(row, "unit"); v != nil {
		o, ok := v.(*js.Object)
		if !ok {
			return "", none, false
		}
		if unit, ok = field(o, "code").(string); !ok {
			return "", none, false
		}
	}
	valueType = js.ToUpper(js.Trim(valueType))
	result := swissValue{unit: unit}
	switch {
	case slices.Contains(belowLimitCodes, valueType) || slices.Contains(traceCodes, valueType):
		result.known = true
	case amount != nil && *amount >= 0:
		result.amount, result.known = *amount, true
	}
	return js.Trim(code), result, true
}

// Record is a food of the database, per 100 g.
type Record struct {
	FoodID, DBID float64
	Name         string
	Category     *string
	Generic      bool
	// Nutrients holds calories, protein, carbs, fat, fiber and every extended
	// nutrient, nil where unknown.
	Nutrients *js.Object
}

func amountIn(values map[string]swissValue, code, unit string) any {
	v, ok := values[code]
	if !ok || !v.known {
		return nil
	}
	if v.amount == 0 {
		return 0.0
	}
	if v.unit == "" {
		return v.amount
	}
	if converted, ok := fooddata.ConvertAmount(v.amount, v.unit, unit); ok {
		return converted
	}
	return nil
}

// parseDetail maps a food/{DBID} answer onto the app's nutrient keys.
func parseDetail(body any) (*Record, issues) {
	var bad issues
	o, ok := bad.object(body, "")
	if !ok {
		return nil, bad
	}
	record := &Record{
		DBID:    bad.integer(o, "id", ""),
		FoodID:  bad.integer(o, "foodid", ""),
		Name:    js.Trim(bad.text(o, "name", "", false)),
		Generic: true,
	}
	if generic := bad.flag(o, "isgeneric", ""); generic != nil {
		record.Generic = *generic
	}
	var list []any
	if v := field(o, "values"); v != nil {
		if list, ok = v.([]any); !ok {
			bad.add("values", "invalid_type")
		}
	}
	if bad != nil {
		return nil, bad
	}

	values := map[string]swissValue{}
	for _, raw := range list {
		if code, v, ok := valueOf(raw); ok {
			if _, known := values[code]; !known {
				values[code] = v
			}
		}
	}
	grams := func(code string) any { return amountIn(values, code, "g") }

	var kcal any
	if v, ok := values["ENERCC"]; ok && v.known {
		kcal = v.amount
	} else if v, ok := values[kjCode]; ok && v.known {
		kcal = round(v.amount/kjPerKcal, 3)
	}
	found := js.NewObject(
		"calories", kcal,
		"protein", grams("PROT625"),
		"carbs", grams("CHO"),
		"fat", grams("FAT"),
		"fiber", grams("FIBT"),
	)
	for _, n := range nutrientCodes {
		unit := unitByKey[n.key]
		if unit == "" {
			unit = "g"
		}
		found.Set(n.key, amountIn(values, n.code, unit))
	}
	var sum float64
	any3 := false
	for _, code := range omega3Codes {
		if v, ok := grams(code).(float64); ok {
			sum, any3 = sum+v, true
		}
	}
	found.Set("omega3", nil)
	if any3 {
		found.Set("omega3", round(sum, 3))
	}
	found.Set("omega6", grams(omega6Code))
	record.Nutrients = found
	record.Category = categories(field(o, "categories"))
	return record, nil
}

// categories joins their names; any that cannot be read gives none.
func categories(v any) *string {
	list, ok := v.([]any)
	if !ok {
		return nil
	}
	var names []string
	for _, entry := range list {
		o, ok := entry.(*js.Object)
		if !ok {
			return nil
		}
		name, ok := field(o, "name").(string)
		if !ok {
			return nil
		}
		if name = js.Trim(name); name != "" {
			names = append(names, name)
		}
	}
	if len(names) == 0 {
		return nil
	}
	joined := strings.Join(names, "; ")
	return &joined
}

// Hit is a match of a search, by name only.
type Hit struct {
	FoodID   float64 `json:"foodId"`
	DBID     float64 `json:"dbid"`
	Name     string  `json:"name"`
	Category *string `json:"category"`
	Generic  bool    `json:"generic"`
}

func rowOf(raw any, bad *issues) (Hit, bool) {
	var own issues
	o, ok := own.object(raw, "")
	if !ok {
		*bad = append(*bad, own...)
		return Hit{}, false
	}
	hit := Hit{
		DBID:    own.integer(o, "id", ""),
		FoodID:  own.integer(o, "foodid", ""),
		Name:    own.text(o, "foodName", "", true),
		Generic: true,
	}
	if generic := own.flag(o, "generic", ""); generic != nil {
		hit.Generic = *generic
	}
	if category, ok := field(o, "categoryNames").(string); ok {
		if category = js.Trim(category); category != "" {
			hit.Category = &category
		}
	}
	*bad = append(*bad, own...)
	return hit, own == nil
}

var coreKeys = []string{"calories", "protein", "carbs", "fat", "fiber"}

// HasCoreNutrients: a food without all five core values cannot become a food in
// the app.
func HasCoreNutrients(values *js.Object) bool {
	for _, key := range coreKeys {
		if _, ok := field(values, key).(float64); !ok {
			return false
		}
	}
	return true
}

var spaces = regexp.MustCompile(`[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+`)

// % and _ are SQL LIKE wildcards, which a search must not hand to the API.
var wildcards = strings.NewReplacer("%", "", "_", "")

// NormalizeQuery is what a query is cached and ranked as.
func NormalizeQuery(query string) string {
	plain := wildcards.Replace(js.ToLower(norm.NFC.String(query)))
	return js.Slice(js.Trim(spaces.ReplaceAllString(plain, " ")), 0, 100)
}

func alphanumeric(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }

// IsQuery reports whether a normalized query has enough letters or digits to be
// worth a search.
func IsQuery(normalized string, minLength int) bool {
	count := 0
	for _, r := range normalized {
		if alphanumeric(r) {
			count++
		}
	}
	return count >= minLength
}

func words(value string) []string {
	return strings.FieldsFunc(value, func(r rune) bool { return !alphanumeric(r) })
}

// NameRank is how well a name answers a query. The part before the first comma
// or parenthesis names the food, the rest describes it. Best first: the name
// itself (0), that first part, a word of it, a word of it ending with the query
// (the head of a compound), one starting with it, a word anywhere, anywhere,
// and last a match the name does not show (7).
func NameRank(query, name string) int {
	q, n := NormalizeQuery(query), NormalizeQuery(name)
	if n == q {
		return 0
	}
	first := n
	if at := strings.IndexAny(n, ",("); at >= 0 {
		first = n[:at]
	}
	first = js.Trim(first)
	if first == q {
		return 1
	}
	head := words(first)
	switch {
	case slices.Contains(head, q):
		return 2
	case slices.ContainsFunc(head, func(w string) bool { return strings.HasSuffix(w, q) }):
		return 3
	case slices.ContainsFunc(head, func(w string) bool { return strings.HasPrefix(w, q) }):
		return 4
	case slices.ContainsFunc(words(n), func(w string) bool { return strings.HasPrefix(w, q) || strings.HasSuffix(w, q) }):
		return 5
	case strings.Contains(n, q):
		return 6
	}
	return 7
}

// RankHits orders matches by rank, generic before branded, shorter names first.
func RankHits(query string, hits []Hit) []Hit {
	type ranked struct {
		hit  Hit
		rank int
	}
	list := make([]ranked, len(hits))
	for i, hit := range hits {
		list[i] = ranked{hit, NameRank(query, hit.Name)}
	}
	number := func(b bool) int {
		if b {
			return 1
		}
		return 0
	}
	slices.SortStableFunc(list, func(a, b ranked) int {
		return cmp.Or(a.rank-b.rank, number(b.hit.Generic)-number(a.hit.Generic),
			js.Len(a.hit.Name)-js.Len(b.hit.Name))
	})
	out := make([]Hit, len(list))
	for i, r := range list {
		out[i] = r.hit
	}
	return out
}
