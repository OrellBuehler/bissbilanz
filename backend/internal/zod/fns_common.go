package zod

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
)

func emptyToUndefined(v any) any {
	if js.IsNullish(v) || v == "" {
		return js.Undef
	}
	return v
}

var _ = transform(
	"0da2b6e3fab8b4a745a3fd14027cbbd16fd5d5b19f863ab255c8b7f2e4c53d3c",
	emptyToUndefined,
	"adminUserDetailQuerySchema.days.transform",
	"aiTaskListQuerySchema.limit.transform",
	"aiTaskListQuerySchema.offset.transform",
	"chatEventsQuerySchema.after.transform",
	"chatEventsQuerySchema.limit.transform",
	"foodsPaginationSchema.limit.transform",
	"foodsPaginationSchema.offset.transform")

func normalizeMealType(v any) any {
	s := str(v)
	// The alias table is a plain object, so these two names read its prototype:
	// a function, which JSON leaves out, and the prototype object.
	switch js.ToLower(s) {
	case "constructor":
		return js.Undef
	case "__proto__":
		return js.NewObject()
	}
	return meals.Normalize(s)
}

var _ = transform(
	"164519ee1cb5175fe21fc3570ddfd522b3ee83a6ca55dd09cd1cfe81099e1220",
	normalizeMealType,
	"aiTaskCreateSchema.mealType.transform")

// parsedDates compares two date strings as new Date(a) and new Date(b) would;
// false when either is invalid.
func parsedDates(a, b any, compare func(a, b float64) bool) bool {
	x, okA := jsDate(str(a))
	y, okB := jsDate(str(b))
	return okA && okB && compare(js.Millis(x), js.Millis(y))
}

func between1900And2100(v any) bool {
	return js.Compare(str(v), "1900-01-01") >= 0 && js.Compare(str(v), "2100-12-31") <= 0
}

var _ = refine(
	"a25c85e010835914e2276fea3aacef0a79cbc4e6f7ac0404a77e0d8b34ab4a1c",
	between1900And2100,
	"entryBaseSchema.date#1.refine",
	"mealPlanRangeSchema.from#1.refine")

func uniqueValues(v any) []any {
	out := []any{}
	list, _ := v.([]any)
	for _, item := range list {
		if !slices.Contains(out, item) {
			out = append(out, item)
		}
	}
	return out
}
