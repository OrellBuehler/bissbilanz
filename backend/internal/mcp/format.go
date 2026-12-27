package mcp

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

// StatusEntry is an entry of formatDailyStatus: the values of one serving.
type StatusEntry struct {
	Calories, Protein, Carbs, Fat, Fiber, Servings float64
	MealType                                       string
}

// FormatDailyStatus is formatDailyStatus. Goals is the stored row as an object,
// nil without one; properties and adjustment are nil while there are none.
func FormatDailyStatus(entries []StatusEntry, goals *js.Object, properties *dayproperties.Properties, adjustment *day.ActivityAdjustment) *js.Object {
	options := day.ActivityAdjustment{CreditPercent: 100}
	if adjustment != nil {
		options = *adjustment
	}
	var activity *float64
	if properties != nil && properties.ActivityCalories != nil {
		v := float64(*properties.ActivityCalories)
		activity = &v
	}

	var totals nutrition.Totals
	names := js.NewObject()
	meals := map[string]*nutrition.Totals{}
	for _, e := range entries {
		macros := nutrition.EntryTotals(nutrition.Macros{Calories: &e.Calories, Protein: &e.Protein, Carbs: &e.Carbs,
			Fat: &e.Fat, Fiber: &e.Fiber}, e.Servings)
		totals = totals.Add(macros)
		// A meal named like a member of Object.prototype finds that member instead
		// of an empty sum, and is missing from the result.
		if isInherited(e.MealType) {
			continue
		}
		if meals[e.MealType] == nil {
			meals[e.MealType] = &nutrition.Totals{}
			names.Set(e.MealType, nil)
		}
		*meals[e.MealType] = meals[e.MealType].Add(macros)
	}
	byMeal := js.NewObject()
	for _, name := range names.Keys() {
		byMeal.Set(name, meals[name].Rounded())
	}

	effective := goals
	var bonus float64
	if adjusted := day.AdjustGoalsForActivity(goals, activity, options); adjusted != nil {
		if bonus, _ = adjusted.Get("activityBonus").(float64); bonus > 0 {
			adjusted.Delete("activityBonus")
			effective = adjusted
		}
	}
	var progress *js.Object
	if effective != nil {
		pct := func(consumed float64, goal string) float64 {
			g, _ := effective.Get(goal).(float64)
			if g <= 0 {
				return 0
			}
			return js.Round(consumed / g * 100)
		}
		progress = js.NewObject(
			"calories", pct(totals.Calories, "calorieGoal"),
			"protein", pct(totals.Protein, "proteinGoal"),
			"carbs", pct(totals.Carbs, "carbGoal"),
			"fat", pct(totals.Fat, "fatGoal"),
			"fiber", pct(totals.Fiber, "fiberGoal"))
	}

	out := js.NewObject("totals", totals.Rounded(), "goals", effective, "progress", progress,
		"entryCount", float64(len(entries)), "byMeal", byMeal)
	if properties != nil {
		if properties.WaterMl != nil {
			out.Set("waterMl", float64(*properties.WaterMl))
		}
		if properties.ActivityCalories != nil {
			out.Set("activityCalories", float64(*properties.ActivityCalories))
		}
		if properties.ActivityNote != nil && *properties.ActivityNote != "" {
			out.Set("activityNote", *properties.ActivityNote)
		}
		if properties.IsFastingDay {
			out.Set("isFastingDay", true)
		}
	}
	if bonus > 0 {
		out.Set("baseGoals", goals).Set("activityBonus", bonus)
	}
	return out
}
