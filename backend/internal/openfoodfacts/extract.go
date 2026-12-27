package openfoodfacts

import (
	"math"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// MaxSeededLabels is how many labels are seeded per product; the head terms are
// what a camera emits, the tail is inert.
const MaxSeededLabels = 6

// Merchandising and processing categories that describe how a product is sold
// or made, not what it physically is.
var stoplist = map[string]bool{
	"plant-based-foods":                    true,
	"plant-based-foods-and-beverages":      true,
	"beverages-and-beverages-preparations": true,
	"groceries":                            true,
	"foods":                                true,
	"meals":                                true,
	"snacks":                               true,
	"desserts":                             true,
	"fermented-foods":                      true,
	"fresh-foods":                          true,
	"frozen-foods":                         true,
	"dried-products":                       true,
	"pasteurised-products":                 true,
	"farming-products":                     true,
	"food-additives":                       true,
}

var englishSlug = regexp.MustCompile(`^en:[a-z0-9-]+$`)

// LabelsFromCategoriesTags picks, out of the ancestor chain of a product, the
// tags that name a physical object.
func LabelsFromCategoriesTags(tags []string) []string {
	candidates := []string{}
	for _, tag := range tags {
		if !englishSlug.MatchString(tag) || stoplist[tag[3:]] {
			continue
		}
		words := []string{}
		for word := range strings.SplitSeq(tag[3:], "-") {
			if word != "" {
				words = append(words, word)
			}
		}
		if len(words) == 0 || len(words) > 2 || words[0] == "and" || words[len(words)-1] == "and" {
			continue
		}
		candidates = append(candidates, strings.Join(words, " "))
	}
	all := labels.NormalizeAll(candidates)
	return all[:min(len(all), MaxSeededLabels)]
}

// ExtractNutrient reads one nutriment, nil without a number. A conversion of 0
// means none.
func ExtractNutrient(nutriments *js.Object, key string, conversion float64) any {
	if key == "" {
		return nil
	}
	var number float64
	switch raw := value(nutriments, key).(type) {
	case float64:
		number = raw
	case string:
		number = js.ParseFloat(raw)
	default:
		return nil
	}
	if math.IsNaN(number) {
		return nil
	}
	if conversion != 0 {
		number *= conversion
	}
	return js.Round(number*100) / 100
}

// ExtractAll gives every nutrient of the catalog, in its order.
func ExtractAll(nutriments *js.Object) *js.Object {
	out := js.NewObject()
	for _, n := range nutrients.All {
		out.Set(n.Key, ExtractNutrient(nutriments, n.OFFKey, n.OFFConversion))
	}
	return out
}

const (
	saltContradictingZeroSodium = 0.05
	sodiumContradictingZeroSalt = 20
)

// DropPlaceholderZeros removes the zeros Open Food Facts stores for nutrients
// nobody entered. A zero stays only where a label declares the nutrient, and not
// for sodium or salt when the other one says the food has some.
func DropPlaceholderZeros(values *js.Object) *js.Object {
	out := js.NewObject()
	for _, key := range values.Keys() {
		v := value(values, key)
		if nutrients.IsUnreliableZero(key, v) {
			v = nil
		}
		out.Set(key, v)
	}
	sodium, salt := value(out, "sodium"), value(out, "salt")
	if s, ok := salt.(float64); ok && sodium == 0.0 && s >= saltContradictingZeroSodium {
		out.Set("sodium", nil)
		sodium = nil
	}
	if s, ok := sodium.(float64); ok && salt == 0.0 && s >= sodiumContradictingZeroSalt {
		out.Set("salt", nil)
	}
	return out
}

func value(o *js.Object, key string) any {
	v, _ := o.Lookup(key)
	return v
}
