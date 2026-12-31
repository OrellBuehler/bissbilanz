package mcp

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/stats"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

func init() {
	Register(
		Tool{"get_eating_patterns", getEatingPatterns},
		Tool{"get_food_diversity", rangeTool(stats.FoodDiversity)},
		Tool{"get_meal_timing", rangeTool(stats.MealTiming)},
		Tool{"get_sleep_food_correlation", rangeTool(func(ctx context.Context, userID, startDate, endDate string) ([]stats.SleepFoodDay, error) {
			return stats.SleepFoodCorrelation(ctx, userID, startDate, endDate, "")
		})},
		Tool{"get_weight_food_series", rangeTool(stats.WeightFoodSeries)},
	)
}

// eatingPatterns is buildEatingPatterns over what the diary holds.
func eatingPatterns(entries []stats.RdaEntry, days []stats.DailyNutrients, zone string, latest *weight.Entry) (*stats.EatingPatterns, error) {
	in := stats.PatternInput{TimeZone: zone}
	for _, e := range entries {
		in.Entries = append(in.Entries, stats.PatternEntry{
			Date: e.Date, MealType: e.MealType, EatenAt: e.EatenAt, Calories: e.Calories, Protein: e.Protein,
			FoodID: e.FoodID, RecipeID: e.RecipeID, FoodName: e.FoodName, Supplement: e.Supplement,
		})
	}
	for _, d := range days {
		in.Days = append(in.Days, analytics.DayTotals{
			Date: d.Date, Calories: d.Calories, Protein: d.Protein, Carbs: d.Carbs, Fat: d.Fat, Fiber: d.Fiber,
		})
	}
	if latest != nil {
		in.BodyWeightKg = &latest.WeightKg
	}
	return stats.BuildEatingPatterns(in)
}

func getEatingPatterns(ctx context.Context, userID string, args any) (any, error) {
	const op = "get eating patterns"
	a := args.(*js.Object)
	startDate, endDate, err := resolveWindow(ctx, userID, a.Get("startDate"), a.Get("endDate"), 90)
	if err != nil {
		return nil, wrap(op, err)
	}
	if refused := guardDateRange(startDate, endDate); refused != nil {
		return refused, nil
	}
	entries, err := stats.RdaEntries(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, wrap(op, err)
	}
	days, err := stats.DailyNutrientTotals(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, wrap(op, err)
	}
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, wrap(op, err)
	}
	latest, err := weight.Latest(ctx, userID)
	if err != nil {
		return nil, wrap(op, err)
	}
	patterns, err := eatingPatterns(entries, days, zone, latest)
	if err != nil {
		return nil, wrap(op, err)
	}
	out := js.NewObject("startDate", startDate, "endDate", endDate)
	rest := plain(patterns).(*js.Object)
	for _, key := range rest.Keys() {
		out.Set(key, rest.Get(key))
	}
	return out, nil
}
