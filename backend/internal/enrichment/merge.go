package enrichment

import (
	"math"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/catalog"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
)

func isEmpty(v any) bool {
	switch x := v.(type) {
	case nil, js.Undefined:
		return true
	case string:
		return js.Trim(x) == ""
	case []any:
		return len(x) == 0
	}
	return false
}

func hasText(s *string) bool { return s != nil && js.Trim(*s) != "" }

// productImage is a product's picture if a client may load it, "" otherwise.
func productImage(value *string) string {
	url := catalog.AllowedImageURL(value)
	if url == nil || !strings.HasPrefix(*url, "https://") || js.Len(*url) > 2048 {
		return ""
	}
	return *url
}

// mergeProduct is mergeOffProduct: what an Open Food Facts product changes on a
// food. food is the stored food as a JSON value.
func mergeProduct(food *js.Object, product *openfoodfacts.Product) *js.Object {
	patch := js.NewObject()
	text := func(key string) *string {
		if s, ok := food.Get(key).(string); ok {
			return &s
		}
		return nil
	}
	if s := product.NutriScore; s != nil && (text("nutriScore") == nil || *text("nutriScore") != *s) {
		patch.Set("nutriScore", *s)
	}
	if n := product.NovaGroup; n != nil && food.Get("novaGroup") != *n {
		patch.Set("novaGroup", *n)
	}
	if len(product.Additives) > 0 && isEmpty(food.Get("additives")) {
		additives := make([]any, len(product.Additives))
		for i, a := range product.Additives {
			additives[i] = a
		}
		patch.Set("additives", additives)
	}
	if hasText(product.IngredientsText) && isEmpty(food.Get("ingredientsText")) {
		patch.Set("ingredientsText", *product.IngredientsText)
	}
	if url := productImage(product.ImageURL); !hasText(text("imageUrl")) && url != "" {
		patch.Set("imageUrl", url)
	}

	size, _ := food.Get("servingSize").(float64)
	unit, _ := food.Get("servingUnit").(string)
	scale, ok := nutrition.Per100Scale(size, unit, "mass", "volume")
	if !ok {
		return patch
	}
	for _, key := range nutrients.AllKeys {
		if !isEmpty(food.Get(key)) {
			continue
		}
		value, ok := product.Nutrients.Get(key).(float64)
		if !ok || math.IsNaN(value) || math.IsInf(value, 0) || value < 0 || nutrients.IsUnreliableZero(key, value) {
			continue
		}
		patch.Set(key, js.Round(value*scale*10000)/10000)
	}
	return patch
}
