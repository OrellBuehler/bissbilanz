package routes

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

// The widget shows the whole day, so every entry counts, not the first page.
const maxDayEntries = 1000

// summary is getWidgetSummary: the day's totals against its activity-adjusted
// goals, calories per meal and the latest weight. date is the device's day, nil
// for the user's own today.
func summary(ctx context.Context, userID string, date *string) (*js.Object, error) {
	var today string
	if date == nil {
		zone, err := preferences.UserTimeZone(ctx, userID)
		if err != nil {
			return nil, err
		}
		if today, err = dates.Today(zone); err != nil {
			return nil, err
		}
		date = &today
	}
	entries, err := foods.ListByDate(ctx, userID, *date, maxDayEntries, 0)
	if err != nil {
		return nil, err
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	properties, err := dayproperties.Get(ctx, userID, *date)
	if err != nil {
		return nil, err
	}
	prefs, err := preferences.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	latest, err := weight.Latest(ctx, userID)
	if err != nil {
		return nil, err
	}

	eaten := make([]mcp.StatusEntry, len(entries.Items))
	for i, e := range entries.Items {
		eaten[i] = mcp.StatusEntry{Calories: e.Calories, Protein: e.Protein, Carbs: e.Carbs, Fat: e.Fat,
			Fiber: e.Fiber, Servings: e.Servings, MealType: e.MealType}
	}
	var row *js.Object
	if stored != nil {
		row = js.NewObject("calorieGoal", stored.CalorieGoal, "proteinGoal", stored.ProteinGoal,
			"carbGoal", stored.CarbGoal, "fatGoal", stored.FatGoal, "fiberGoal", stored.FiberGoal)
	}
	var adjustment *day.ActivityAdjustment
	if prefs != nil {
		percent := float64(prefs.ActivityCreditPercent)
		o := day.ActivityAdjustmentOptions(&prefs.ActivityGoalAdjustment, &percent)
		adjustment = &o
	}
	status := mcp.FormatDailyStatus(eaten, row, properties, adjustment)

	var shown *js.Object
	if g, _ := status.Get("goals").(*js.Object); g != nil {
		shown = js.NewObject()
		for _, key := range []string{"calorieGoal", "proteinGoal", "carbGoal", "fatGoal", "fiberGoal"} {
			shown.Set(key, g.Get(key))
		}
	}
	byMeal := status.Get("byMeal").(*js.Object)
	meals := []any{}
	for _, name := range byMeal.Keys() {
		meals = append(meals, js.NewObject("mealType", name, "calories", byMeal.Get(name).(nutrition.Totals).Calories))
	}
	var lastWeight *js.Object
	if latest != nil {
		lastWeight = js.NewObject("weightKg", latest.WeightKg, "entryDate", latest.EntryDate)
	}
	return js.NewObject("date", *date, "totals", status.Get("totals"), "goals", shown,
		"meals", meals, "latestWeight", lastWeight), nil
}
