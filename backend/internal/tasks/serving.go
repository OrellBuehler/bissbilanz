package tasks

import (
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

type measure struct {
	Amount float64
	Unit   string
}

var measureFactors = map[string]measure{
	"ml": {1, "ml"}, "cl": {10, "ml"}, "dl": {100, "ml"}, "l": {1000, "ml"},
	"liter": {1000, "ml"}, "liters": {1000, "ml"}, "litre": {1000, "ml"}, "litres": {1000, "ml"},
	"g": {1, "g"}, "kg": {1000, "g"},
}

// JavaScript's \s, and its (?![a-z]) as what may follow the unit.
const (
	spaces        = `[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]*`
	amountPattern = `([0-9]+(?:[.,][0-9]+)?)`
	unitPattern   = `([mM][lL]|[cC][lL]|[dD][lL]|[kK][gG]|[gG]|[lL]|[lL][iI][tT][eE][rR][sS]?|[lL][iI][tT][rR][eE][sS]?)(?:$|[^a-zA-Z])`
)

var (
	multipack = regexp.MustCompile(`([0-9]+)` + spaces + `[xX×]` + spaces + amountPattern + spaces + unitPattern)
	single    = regexp.MustCompile(amountPattern + spaces + unitPattern)
	bracketed = regexp.MustCompile(`\(([^)]*)\)`)
)

func measureOf(value, unit string) *measure {
	row := measureFactors[strings.ToLower(unit)]
	amount, err := strconv.ParseFloat(strings.Replace(value, ",", ".", 1), 64)
	if err != nil {
		amount = math.Inf(1)
	}
	return &measure{js.Round(amount*row.Amount*100) / 100, row.Unit}
}

// parseMeasure is the first amount in a pack text such as "330 ml" or
// "6 x 33 cl" (one unit of a multipack).
func parseMeasure(text *string) *measure {
	if text == nil || *text == "" {
		return nil
	}
	if m := multipack.FindStringSubmatch(*text); m != nil {
		return measureOf(m[2], m[3])
	}
	var found []string
	if inside := bracketed.FindStringSubmatch(*text); inside != nil && inside[1] != "" {
		found = single.FindStringSubmatch(inside[1])
	}
	if found == nil {
		found = single.FindStringSubmatch(*text)
	}
	if found == nil {
		return nil
	}
	return measureOf(found[1], found[2])
}

// The most a container can hold and still be one person's serving.
const singleServeMaxML = 500

type suggestedServing struct {
	measure
	kind, text string
}

type servingHint struct {
	liquid    bool
	suggested *suggestedServing
}

// servingHintOf is what an Open Food Facts product says about its unit and
// serving, from the texts printed on the pack.
func servingHintOf(product *js.Object) servingHint {
	text := func(key string) *string {
		if s, ok := product.Get(key).(string); ok {
			return &s
		}
		return nil
	}
	quantityText, servingText := text("quantity"), text("servingDescription")
	quantity, serving := parseMeasure(quantityText), parseMeasure(servingText)
	hint := servingHint{liquid: (quantity != nil && quantity.Unit == "ml") || (serving != nil && serving.Unit == "ml")}
	if serving != nil {
		kind := "label"
		if quantity != nil && math.Abs(quantity.Amount-serving.Amount) <= 0.05*quantity.Amount {
			kind = "container"
		}
		hint.suggested = &suggestedServing{*serving, kind, *servingText}
		return hint
	}
	if quantity != nil && quantity.Unit == "ml" && quantity.Amount <= singleServeMaxML {
		hint.suggested = &suggestedServing{*quantity, "container", *quantityText}
	}
	return hint
}

type offHint struct {
	name    string
	serving servingHint
	per100  fooddata.Macros
}

func finiteNumber(v any) *float64 {
	switch n := v.(type) {
	case float64:
		if !math.IsNaN(n) && !math.IsInf(n, 0) {
			return &n
		}
	case int:
		f := float64(n)
		return &f
	}
	return nil
}

func offHintOf(product *js.Object) offHint {
	return offHint{
		name:    str(product.Get("name")),
		serving: servingHintOf(product),
		per100: fooddata.Macros{
			Calories: finiteNumber(product.Get("calories")), Protein: finiteNumber(product.Get("protein")),
			Carbs: finiteNumber(product.Get("carbs")), Fat: finiteNumber(product.Get("fat")),
			Fiber: finiteNumber(product.Get("fiber")),
		},
	}
}

func round2(value float64) float64 { return js.Round(value*100) / 100 }

type servingFood struct {
	fooddata.ServingMacros
	servingSize float64
	servingUnit string
}

// checkAgainstOff says what is wrong with a create_food call when the model
// pulled the product from Open Food Facts earlier in the run, "" when nothing.
func checkAgainstOff(food servingFood, hint offHint, realServings, checkValues bool) string {
	number := js.NumberString
	problems := []string{}
	liquid, suggested := hint.serving.liquid, hint.serving.suggested
	rescaled := false

	if liquid && nutrition.Dimension(food.servingUnit) == "mass" {
		rescaled = true
		problems = append(problems, "Open Food Facts gives this product's content in ml, so it is a liquid, but you set servingUnit "+
			food.servingUnit+". Liquids use ml. Its per-100 figures are per 100 ml, so only the unit you scale them to changes.")
	}
	if realServings && suggested != nil && food.servingSize == 100 && suggested.Amount != 100 {
		rescaled = true
		because := "it is the serving printed on the pack"
		if suggested.kind == "container" {
			because = "it is a single-serve container, so the whole container is one serving"
		}
		problems = append(problems, `You set servingSize 100, but the pack says "`+suggested.text+`": `+because+
			". Use servingSize "+number(suggested.Amount)+" "+suggested.Unit+" and multiply every per-100 value by "+
			number(round2(suggested.Amount/100))+".")
	}
	if rescaled {
		return strings.Join(problems, " ") + " Nothing was created. Fix this and call create_food again with every value scaled to the serving you store. If the pack and the nutrition table really are as you set them (for example ice cream sold by volume but labelled per 100 g), repeat the call unchanged."
	}
	if !checkValues {
		return ""
	}
	scale, ok := nutrition.Per100Scale(food.servingSize, food.servingUnit, "mass", "volume")
	if !ok {
		return ""
	}
	comparison := fooddata.Compare(hint.per100, food.ServingMacros, scale)
	if comparison.Matches {
		return ""
	}
	var values []string
	comparison.RecordPerServing.Each(func(key string, value any) {
		amount, _ := value.(float64)
		values = append(values, key+" "+number(amount))
	})
	return "Your " + strings.Join(comparison.Mismatched, ", ") + " for " + number(food.servingSize) + " " + food.servingUnit +
		" do not match Open Food Facts for this barcode scaled to that serving (" + strings.Join(values, ", ") +
		"). Open Food Facts figures are per 100 g or ml: multiply them by servingSize ÷ 100. Nothing was created. If the label in the photo differs from Open Food Facts, repeat the call unchanged."
}
