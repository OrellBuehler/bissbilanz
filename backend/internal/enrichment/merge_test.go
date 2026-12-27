package enrichment

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestMergeProduct(t *testing.T) {
	vectors.Replay(t, "mergeProduct", func(args vectors.Args) (any, error) {
		values := args.Values()
		given := values[1].(*js.Object)
		text := func(key string) *string {
			if s, ok := given.Get(key).(string); ok {
				return &s
			}
			return nil
		}
		product := &openfoodfacts.Product{
			NutriScore:      text("nutriScore"),
			IngredientsText: text("ingredientsText"),
			ImageURL:        text("imageUrl"),
			Nutrients:       given,
		}
		if n, ok := given.Get("novaGroup").(float64); ok {
			product.NovaGroup = &n
		}
		for _, additive := range given.Get("additives").([]any) {
			product.Additives = append(product.Additives, additive.(string))
		}
		return mergeProduct(values[0].(*js.Object), product), nil
	})
}

func TestBackoff(t *testing.T) {
	vectors.Replay(t, "backoff", func(args vectors.Args) (any, error) {
		var attempt int
		var retryAfter *int
		args.Into(&attempt, &retryAfter)
		return backoffMillis(attempt, retryAfter), nil
	})
}
