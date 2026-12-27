package zod

import "github.com/OrellBuehler/bissbilanz/backend/internal/js"

func fromNotAfterTo(v any) bool { return js.Compare(str(prop(v, "from")), str(prop(v, "to"))) <= 0 }

var _ = refine(
	"5cdc2808c2943a4a0b183a4c08afe4c58abf9cc0177f4a0b8d7318472362a08a",
	fromNotAfterTo,
	"mealPlanRangeSchema.refine")

func withinPlanRange(v any) bool {
	return parsedDates(prop(v, "from"), prop(v, "to"), func(from, to float64) bool {
		return (to-from)/86_400_000 < 400
	})
}

var _ = refine(
	"7269d3e0ead008ee4f0c22e3163ecc5ee8256e923662013398ac9c1c21854b72",
	withinPlanRange,
	"mealPlanRangeSchema#1.refine")

func mealSources(v any) int {
	n := 0
	for _, key := range []string{"foodId", "recipeId", "quickName"} {
		if truthy(prop(v, key)) {
			n++
		}
	}
	return n
}

func oneMealSource(v any) bool { return mealSources(v) == 1 }

func atMostOneMealSource(v any) bool { return mealSources(v) <= 1 }

var _ = refine(
	"f4fc055e5aad33db64221f678e0d05de01f5d522381d0c607d9f3adf147eeee5",
	oneMealSource,
	"plannedMealUpsertSchema.refine")

var _ = refine(
	"b002c76cc21deffadaf5b7fcf4c032df2a44bd83774f4d93ea70b4d915242149",
	atMostOneMealSource,
	"plannedMealUpdateSchema.refine")
