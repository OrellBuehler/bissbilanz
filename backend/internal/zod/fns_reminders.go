package zod

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func mealTypeMatchesKind(v any) bool {
	if prop(v, "kind") == "meal" {
		return truthy(prop(v, "mealType"))
	}
	return js.IsNullish(prop(v, "mealType"))
}

func mealTypeMatchesKindIfSent(v any) bool {
	return js.IsUndefined(prop(v, "kind")) || mealTypeMatchesKind(v)
}

var _ = refine(
	"47fa9ed2842abd75e4e83daa03b69ecca394309fabe05d62a66e3ff005390d1b",
	mealTypeMatchesKind,
	"reminderCreateSchema.refine")

var _ = refine(
	"50131616ec584201efea09e996a00b9d5c24fd84d8749fba53e49b0175b25da9",
	mealTypeMatchesKindIfSent,
	"reminderUpdateSchema.refine")

func sortedWeekdays(days []any) []any {
	out := uniqueValues(days)
	slices.SortStableFunc(out, func(a, b any) int {
		x, _ := toNumber(a)
		y, _ := toNumber(b)
		switch {
		case x < y:
			return -1
		case x > y:
			return 1
		}
		return 0
	})
	return out
}

func weekdaysOrAll(v any) any {
	if days, _ := v.([]any); len(days) > 0 {
		return sortedWeekdays(days)
	}
	return []any{0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0}
}

func weekdays(v any) any {
	days, _ := v.([]any)
	return sortedWeekdays(days)
}

var _ = transform(
	"86ae3e1c2a26f4855a66a2b19a0326ea2ae8c5c606c7a450ed6ceecc299bc3ec",
	weekdaysOrAll,
	"reminderCreateSchema.weekdays.transform")

var _ = transform(
	"51b38eb9f4984d8535558582510a7b2086917cceaa5eda882dd1413b462144a7",
	weekdays,
	"reminderUpdateSchema.weekdays.transform")
