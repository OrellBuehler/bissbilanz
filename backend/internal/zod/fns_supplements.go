package zod

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/schedule"
)

func foodOrFoodID(v any) bool { return truthy(prop(v, "foodId")) != truthy(prop(v, "food")) }

var _ = refine(
	"74732840a01f96ff0fe1ca94b78f3a4552eb6810cc4ef119184608c71eeba7cd",
	foodOrFoodID,
	"ingredientSchema.refine",
)

var _ = refine(
	"77aaf4c07c8c9ae1cd761b422a9891722dcbf4f32c754c97bbdb55bfb673f87a",
	foodOrFoodID,
	"mcp:create_supplement.ingredients[].refine",
)

// calendarDate is isCalendarDate, where the years 0 to 99 never match because
// Date.UTC reads them as 1900 to 1999.
func calendarDate(v any) bool {
	s := str(v)
	if len(s) != 10 || s[4] != '-' || s[7] != '-' || strings.Trim(s[:4]+s[5:7]+s[8:], "0123456789") != "" {
		return false
	}
	t, err := time.Parse(time.DateOnly, s)
	year, _ := strconv.Atoi(s[:4])
	return err == nil && t.Year() == year && year > 99
}

var _ = refine(
	"5692f8f97a4b56694ea7036377387d0f25e76e7e36581bfe6346fd8160fb9a83",
	calendarDate,
	"importArchiveSchema.supplements[].scheduleStartDate#1.refine")

func readableRule(v any) bool {
	_, ok := schedule.Parse(str(v))
	return ok
}

func canonicalRule(v any) any {
	rule, ok := schedule.Normalize(str(v))
	if !ok {
		return nil
	}
	return rule
}

var _ = refine(
	"acfa82ed68ee49ea61add015747fd034b3cb8a8b3031ac30f0c6984b298aa413",
	readableRule,
	"importArchiveSchema.supplements[].scheduleRule#1.refine")

var _ = transform(
	"cac2e398dfc1101e8ca3b01efaa08faafb766e78b474e5608fa0862291eee265",
	canonicalRule,
	"importArchiveSchema.supplements[].scheduleRule.transform")

func scheduleGiven(v any, add func(*js.Object)) {
	hasRule := !js.IsNullish(prop(v, "scheduleRule"))
	kind := prop(v, "scheduleType")
	if !hasRule && js.IsUndefined(kind) {
		add(custom("scheduleRule or scheduleType is required", "scheduleRule"))
	}
	days := prop(v, "scheduleDays")
	if !hasRule && (kind == "weekly" || kind == "specific_days") && !(truthy(days) && count(days) > 0) {
		add(custom("scheduleDays required for weekly/specific_days schedules", "scheduleDays"))
	}
}

var _ = superRefine(
	"8e5913d48a47679b2bcabfab99fa147da538893c526a3d6cabe35a392393bf60",
	scheduleGiven,
	"supplementCreateSchema.superRefine")

func anytimeAsNull(v any) any {
	if v == "anytime" {
		return nil
	}
	return v
}

func sortedTimes(v any) any {
	out := uniqueValues(v)
	slices.SortStableFunc(out, func(a, b any) int { return js.Compare(str(a), str(b)) })
	return out
}

var _ = transform(
	"65dac188badeb208b20ef821cd880be9fdb396492ca3087a2701dc92f7266ef6",
	anytimeAsNull,
	"supplementCreateSchema.timeOfDay.transform")

var _ = transform(
	"ad5d4b124f911849fdce7e32a0d47e8ba27644d690c1e9affd9e7a1828e71686",
	sortedTimes,
	"supplementCreateSchema.reminderTimes.transform")
