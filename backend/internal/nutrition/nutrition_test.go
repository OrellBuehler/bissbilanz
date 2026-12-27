package nutrition

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "factor", func(args vectors.Args) (any, error) {
		var from, to string
		args.Into(&from, &to)
		return vectors.OrNull(ConversionFactor(from, to)), nil
	})
	vectors.Replay(t, "per100", func(args vectors.Args) (any, error) {
		var size float64
		var unit string
		var dimensions []string
		args.Into(&size, &unit, &dimensions)
		return vectors.OrNull(Per100Scale(size, unit, dimensions...)), nil
	})
	vectors.Replay(t, "convert", func(args vectors.Args) (any, error) {
		var quantity float64
		var from, to string
		args.Into(&quantity, &from, &to)
		return ConvertQuantity(quantity, from, to), nil
	})
	vectors.Replay(t, "valid", func(args vectors.Args) (any, error) {
		var code string
		args.Into(&code)
		return IsValidBarcode(code), nil
	})
	vectors.Replay(t, "canonical", func(args vectors.Args) (any, error) {
		var code string
		args.Into(&code)
		key := CanonicalBarcode(code)
		return vectors.OrNull(key, key != ""), nil
	})
	vectors.Replay(t, "product", func(args vectors.Args) (any, error) {
		var code string
		args.Into(&code)
		key := ProductBarcode(code)
		return vectors.OrNull(key, key != ""), nil
	})
	vectors.Replay(t, "scale", func(args vectors.Args) (any, error) {
		var source struct {
			TotalServings float64
			CookedWeight  *float64
		}
		var amount float64
		var mode string
		args.Into(&source, &amount, &mode)
		return vectors.OrNull(RecipeScaleFactor(source.TotalServings, source.CookedWeight, amount, mode)), nil
	})
	vectors.Replay(t, "round", func(args vectors.Args) (any, error) { return Round(args.Values()[0]), nil })
}

func TestRoundStructs(t *testing.T) {
	fiber := 1.26
	type food struct {
		Fiber *float64 `json:"fiber"`
		Name  string   `json:"name"`
	}
	type entry struct {
		Totals
		Servings float64 `json:"servings"`
		Foods    []food  `json:"foods"`
		Omega3   any     `json:"omega3"`
	}
	in := entry{Totals{Calories: 1.5, Fat: 0.25}, 0.333, []food{{&fiber, "x"}}, 0.26}
	got := Round([]*entry{&in})[0]
	if got.Calories != 2 || got.Fat != 0.3 || got.Servings != 0.333 || *got.Foods[0].Fiber != 1.3 || got.Omega3 != 0.3 {
		t.Errorf("got %+v", got)
	}
}
