package supplements

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// A supplement's ingredient is a name and a dose as text ("Magnesium",
// "400 mg"). This is src/lib/utils/supplement-nutrients.ts, which reads that as
// a nutrient amount.

// names are the names, English and German, that mean the nutrient itself: a salt
// or an oil weighs more than what it carries.
var names = map[string][]string{
	"omega3": {"omega3", "omega3 fatty acids", "omega3 fettsäuren", "epa", "dha", "epa dha", "dha epa",
		"omega3 epa dha", "omega3 dha epa"},
	"omega6":     {"omega6", "omega6 fatty acids", "omega6 fettsäuren"},
	"sodium":     {"sodium", "natrium"},
	"potassium":  {"potassium", "kalium"},
	"calcium":    {"calcium", "kalzium"},
	"iron":       {"iron", "eisen"},
	"magnesium":  {"magnesium"},
	"phosphorus": {"phosphorus", "phosphor"},
	"zinc":       {"zinc", "zink"},
	"copper":     {"copper", "kupfer"},
	"manganese":  {"manganese", "mangan"},
	"selenium":   {"selenium", "selen"},
	"iodine":     {"iodine", "iod", "jod"},
	"fluoride":   {"fluoride", "fluorid"},
	"chromium":   {"chromium", "chrom"},
	"molybdenum": {"molybdenum", "molybdän"},
	"chloride":   {"chloride", "chlorid"},
	"vitaminA":   {"vitamin a", "retinol"},
	"vitaminC":   {"vitamin c", "ascorbic acid", "ascorbinsäure"},
	"vitaminD":   {"vitamin d", "vitamin d2", "vitamin d3", "d3", "cholecalciferol", "colecalciferol"},
	"vitaminE":   {"vitamin e"},
	"vitaminK":   {"vitamin k", "vitamin k1", "vitamin k2", "vitamin k2 mk7", "k1", "k2", "k2 mk7"},
	"vitaminB1":  {"vitamin b1", "b1", "thiamin", "thiamine"},
	"vitaminB2":  {"vitamin b2", "b2", "riboflavin"},
	"vitaminB3":  {"vitamin b3", "b3", "niacin", "niacinamide", "nicotinamide", "nicotinamid"},
	"vitaminB5":  {"vitamin b5", "b5", "pantothenic acid", "pantothensäure"},
	"vitaminB6":  {"vitamin b6", "b6", "pyridoxine", "pyridoxin"},
	"vitaminB7":  {"vitamin b7", "b7", "biotin"},
	"vitaminB9":  {"vitamin b9", "b9", "folate", "folat", "folic acid", "folsäure"},
	"vitaminB12": {"vitamin b12", "b12", "cobalamin", "methylcobalamin", "cyanocobalamin"},
	"caffeine":   {"caffeine", "koffein", "coffein"},
}

var keyByName = func() map[string]string {
	out := map[string]string{}
	for key, list := range names {
		for _, name := range list {
			out[name] = key
		}
	}
	return out
}()

var milligrams = map[string]float64{"g": 1000, "mg": 1, "µg": 0.001}

// microgramsPerIU leaves out vitamin E: its unit depends on the form.
var microgramsPerIU = map[string]float64{"vitaminA": 0.3, "vitaminD": 0.025}

// space is what JavaScript's \s matches.
const space = `[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]`

var (
	bracketed  = regexp.MustCompile(`\([^\n\r\x{2028}\x{2029}]*?\)`)
	separators = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	multiplied = regexp.MustCompile(`(?i)\d` + space + `*[x×*]` + space + `*\d`)
	thousands  = regexp.MustCompile(`^\d{1,3}(?:[.,]\d{3})+$`)
	amountHead = regexp.MustCompile(`^(\d[\d.,'’]*)` + space + `*`)
	// The units of an amount in the order they are tried.
	units = func() []*regexp.Regexp {
		var out []*regexp.Regexp
		for _, unit := range []string{"mg", "mcg", "ug", "µg", "μg", "g", "iu", "ie",
			`i\.` + space + `?u\.`, `i\.` + space + `?e\.`} {
			out = append(out, regexp.MustCompile(`(?i)^(?:`+unit+`)`))
		}
		return out
	}()
	doseForm = regexp.MustCompile(`^([\d.,]+)` + space + `*(` + strings.Replace(space, "[", "[^", 1) + `+)$`)
)

// maxDoseLength: a dose is a few words; a longer text is a product's ingredient
// list.
const maxDoseLength = 200

// NutrientKey is supplementNutrientKey: the nutrient an ingredient is named
// after, or "".
func NutrientKey(name string) string {
	spaced := separators.ReplaceAllString(bracketed.ReplaceAllString(js.ToLower(name), " "), " ")
	// A letter, a space and a digit lose the space: "vitamin b 12".
	runes := []rune(spaced)
	var b strings.Builder
	for i := 0; i < len(runes); i++ {
		b.WriteRune(runes[i])
		if unicode.IsLetter(runes[i]) && i+2 < len(runes) && runes[i+1] == ' ' && runes[i+2] >= '0' && runes[i+2] <= '9' {
			i++
		}
	}
	return keyByName[js.Trim(b.String())]
}

// parseAmount refuses a comma or point before exactly three digits, which reads
// as either sign.
func parseAmount(text string) (float64, bool) {
	digits := strings.TrimRight(strings.NewReplacer("'", "", "’", "").Replace(text), ".,")
	if thousands.MatchString(digits) && !strings.HasPrefix(digits, "0") {
		return 0, false
	}
	amount := js.ParseNumber(strings.Replace(digits, ",", ".", 1))
	return amount, !math.IsNaN(amount) && !math.IsInf(amount, 0) && amount > 0
}

func nutrientUnit(key string) string {
	for _, def := range nutrients.All {
		if def.Key == key {
			return def.Unit
		}
	}
	return ""
}

func convert(amount float64, unit, key string) (float64, bool) {
	target := milligrams[nutrientUnit(key)]
	symbol := strings.Map(func(r rune) rune {
		if r == '.' || js.IsSpace(r) {
			return -1
		}
		return r
	}, js.ToLower(unit))
	if symbol == "iu" || symbol == "ie" {
		micrograms, ok := microgramsPerIU[key]
		if !ok {
			return 0, false
		}
		return float64(float64(amount*micrograms)*milligrams["µg"]) / target, true
	}
	factor, ok := milligrams[symbol]
	if !ok {
		factor = milligrams["µg"]
	}
	return float64(amount*factor) / target, true
}

type amountText struct{ number, unit string }

// amounts are the matches of /(\d[\d.,'’]*)\s*(unit)(?![\p{L}\p{N}])/giu.
func amounts(dose string) []amountText {
	var out []amountText
	for i := 0; i < len(dose); {
		head := amountHead.FindStringSubmatch(dose[i:])
		if head == nil {
			i++
			continue
		}
		rest := dose[i+len(head[0]):]
		end := 0
		for _, unit := range units {
			match := unit.FindString(rest)
			if match == "" {
				continue
			}
			next, size := utf8.DecodeRuneInString(rest[len(match):])
			if size > 0 && (unicode.IsLetter(next) || unicode.IsNumber(next)) {
				continue
			}
			out = append(out, amountText{head[1], match})
			end = i + len(head[0]) + len(match)
			break
		}
		if end == 0 {
			i++
		} else {
			i = end
		}
	}
	return out
}

// sixDigits is Number(x.toPrecision(6)), which rounds a tie up.
func sixDigits(x float64) float64 {
	// Every digit of the binary value, so that only a true half is one.
	exact := strconv.FormatFloat(x, 'e', 800, 64)
	mantissa, exponent, _ := strings.Cut(exact, "e")
	digits := strings.Replace(mantissa, ".", "", 1)
	head, _ := strconv.Atoi(digits[:6])
	if digits[6] >= '5' {
		head++
	}
	e, _ := strconv.Atoi(exponent)
	out, _ := strconv.ParseFloat(strconv.Itoa(head)+"e"+strconv.Itoa(e-5), 64)
	return out
}

// Nutrients is supplementNutrients: the amount of a nutrient an ingredient
// brings, under its key and in its unit, or nil when the name is not a
// nutrient's or the dose does not say.
func Nutrients(name string, dose *string) *js.Object {
	key := NutrientKey(name)
	if key == "" || dose == nil || *dose == "" || js.Len(*dose) > maxDoseLength || multiplied.MatchString(*dose) {
		return nil
	}
	var values []float64
	for _, found := range amounts(*dose) {
		amount, ok := parseAmount(found.number)
		if ok {
			amount, ok = convert(amount, found.unit, key)
		}
		if !ok {
			return nil
		}
		values = append(values, amount)
	}
	if len(values) == 0 {
		return nil
	}
	first := values[0]
	for _, v := range values {
		if !(math.Abs(v-first) <= first/20) {
			return nil
		}
	}
	return js.NewObject(key, sixDigits(first))
}

var macroKeys = []string{"calories", "protein", "carbs", "fat", "fiber"}

// StatesNutrition is statesNutrition: a macro above zero or any nutrient value.
func StatesNutrition(food *js.Object) bool {
	for _, key := range macroKeys {
		if v, ok := food.Get(key).(float64); ok && v > 0 {
			return true
		}
	}
	for _, key := range nutrients.AllKeys {
		if !js.IsNullish(food.Get(key)) {
			return true
		}
	}
	return false
}

func doseOf(text *string) string {
	trimmed := ""
	if text != nil {
		trimmed = js.ToLower(js.Trim(*text))
	}
	if js.Len(trimmed) > maxDoseLength {
		return trimmed
	}
	if match := doseForm.FindStringSubmatch(trimmed); match != nil {
		if amount := js.ParseNumber(strings.Replace(match[1], ",", ".", 1)); amount != 0 && !math.IsNaN(amount) {
			return js.NumberString(amount) + " " + match[2]
		}
	}
	return trimmed
}

// IsSameIngredient reports the same name and dose; "450.0 mg" is "450 mg".
func IsSameIngredient(name string, dose *string, otherName string, otherDose *string) bool {
	return js.ToLower(js.Trim(name)) == js.ToLower(js.Trim(otherName)) && doseOf(dose) == doseOf(otherDose)
}
