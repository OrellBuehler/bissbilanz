package supplements

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func orNil(o *js.Object) any {
	if o == nil {
		return nil
	}
	return o
}

func TestVectors(t *testing.T) {
	vectors.Replay(t, "key", func(args vectors.Args) (any, error) {
		var name string
		args.Into(&name)
		if key := NutrientKey(name); key != "" {
			return key, nil
		}
		return nil, nil
	})
	vectors.Replay(t, "nutrients", func(args vectors.Args) (any, error) {
		var name string
		var dose *string
		args.Into(&name, &dose)
		return orNil(Nutrients(name, dose)), nil
	})
	type ingredient struct {
		Name            string  `json:"name"`
		IngredientsText *string `json:"ingredientsText"`
	}
	vectors.Replay(t, "same", func(args vectors.Args) (any, error) {
		var a, b ingredient
		args.Into(&a, &b)
		return IsSameIngredient(a.Name, a.IngredientsText, b.Name, b.IngredientsText), nil
	})
	vectors.Replay(t, "states", func(args vectors.Args) (any, error) {
		return StatesNutrition(args.Values()[0].(*js.Object)), nil
	})
	vectors.Replay(t, "schedule", func(args vectors.Args) (any, error) {
		call := args.Values()[0].(*js.Object)
		var stored *db.SupplementsRow
		if o, ok := call.Get("stored").(*js.Object); ok {
			stored = &db.SupplementsRow{}
			stored.ScheduleType, _ = o.Get("scheduleType").(string)
			stored.ScheduleRule = optionalText(o.Get("scheduleRule"))
			if list, ok := o.Get("scheduleDays").([]any); ok {
				days := intsOf(list)
				stored.ScheduleDays = &days
			}
		}
		columns, err := ResolveScheduleWrite(call.Get("input").(*js.Object), stored)
		return orNil(columns), err
	})
}
