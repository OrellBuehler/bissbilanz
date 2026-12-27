package zod

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

func nutrientKeysOnly(v any) bool {
	o, _ := v.(*js.Object)
	return !slices.ContainsFunc(o.Keys(), func(key string) bool { return !nutrients.IsKey(key) })
}

var _ = refine(
	"517e2480a02a2e8a385726be0a51fa33b681fda8237fb27397134e86a725952a",
	nutrientKeysOnly,
	"entryBaseSchema.quickNutrients.refine")

func entryHasSource(v any) bool {
	if truthy(prop(v, "foodId")) || truthy(prop(v, "recipeId")) {
		return true
	}
	calories := prop(v, "quickCalories")
	f, _ := toNumber(calories)
	return !js.IsNullish(calories) && f > 0
}

var _ = refine(
	"d1d9851fdbaa3e2de8bc2a7287acbd6a6866112615d024ee910f2f626aa65ef1",
	entryHasSource,
	"entryCreateSchema.refine")

func endedAfterStarted(v any) bool {
	started, ended := prop(v, "startedAt"), prop(v, "endedAt")
	return !truthy(started) || !truthy(ended) ||
		parsedDates(ended, started, func(end, start float64) bool { return end > start })
}

var _ = refine(
	"7558659147192d0f98ee7548abdb2ed0f754fa568b7066184e8c54b273df8b30",
	endedAfterStarted,
	"fastingSessionUpdateSchema.refine")
