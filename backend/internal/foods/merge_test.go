package foods_test

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestDuplicates(t *testing.T) {
	vectors.Replay(t, "normalize", func(args vectors.Args) (any, error) {
		var value string
		args.Into(&value)
		return foods.NormalizeName(value), nil
	})
	vectors.Replay(t, "similarity", func(args vectors.Args) (any, error) {
		var a, b string
		args.Into(&a, &b)
		return foods.Similarity(a, b), nil
	})
	vectors.Replay(t, "macrosSimilar", func(args vectors.Args) (any, error) {
		var a, b foods.MacroRow
		args.Into(&a, &b)
		return foods.MacrosSimilar(a, b), nil
	})
	vectors.Replay(t, "groupSimilar", func(args vectors.Args) (any, error) {
		var rows []foods.MacroRow
		args.Into(&rows)
		return foods.GroupBySimilarNameAndMacros(rows), nil
	})
}

func TestMergeRules(t *testing.T) {
	vectors.Replay(t, "computeMergedFood", func(args vectors.Args) (any, error) {
		values := args.Values()
		return foods.ComputeMergedFood(values[0].(*js.Object), values[1].(*js.Object)), nil
	})
	vectors.Replay(t, "rescale", func(args vectors.Args) (any, error) {
		type serving struct {
			ServingSize float64
			ServingUnit string
		}
		var source, keeper serving
		var ingredient struct {
			Quantity    float64
			ServingUnit string
		}
		args.Into(&source, &keeper, &ingredient)
		quantity, unit := foods.RescaleIngredient(ingredient.Quantity, ingredient.ServingUnit,
			source.ServingSize, source.ServingUnit, keeper.ServingSize, keeper.ServingUnit)
		return js.NewObject(
			"factor", foods.ServingsRescaleFactor(source.ServingSize, source.ServingUnit, keeper.ServingSize, keeper.ServingUnit),
			"ingredient", js.NewObject("quantity", quantity, "servingUnit", unit),
		), nil
	})
}
