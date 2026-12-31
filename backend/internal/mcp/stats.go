package mcp

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/stats"
)

func init() {
	Register(
		Tool{"get_weekly_stats", averageStats("get weekly stats", stats.Weekly)},
		Tool{"get_monthly_stats", averageStats("get monthly stats", stats.Monthly)},
		Tool{"get_daily_breakdown", getDailyBreakdown},
		Tool{"get_meal_breakdown", rangeTool(stats.MealBreakdown)},
		Tool{"get_top_foods", getTopFoods},
		Tool{"get_calendar_stats", getCalendarStats},
		Tool{"get_streaks", getStreaks},
		Tool{"get_maintenance_calories", getMaintenanceCalories},
	)
}

// averageStats is the handler of the weekly and the monthly stats: the given
// range, or the default one without both ends of it.
func averageStats(op string, usual func(context.Context, string) (nutrition.Totals, error)) Call {
	return func(ctx context.Context, userID string, args any) (any, error) {
		a := args.(*js.Object)
		startDate, _ := a.Get("startDate").(string)
		endDate, _ := a.Get("endDate").(string)
		if startDate == "" || endDate == "" {
			totals, err := usual(ctx, userID)
			if err != nil {
				return nil, wrap(op, err)
			}
			return totals, nil
		}
		if refused := guardDateRange(startDate, endDate); refused != nil {
			return refused, nil
		}
		entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
		if err != nil {
			return nil, wrap(op, err)
		}
		fastingDays, err := dayproperties.FastingDays(ctx, userID, startDate, endDate)
		if err != nil {
			return nil, wrap(op, err)
		}
		return stats.ComputeAverages(entries, fastingDays), nil
	}
}

// rangeTool is a handler that answers what a query over a range returns. The
// original does not await it, so its failure is nobody's message.
func rangeTool[T any](load func(ctx context.Context, userID, startDate, endDate string) (T, error)) Call {
	return func(ctx context.Context, userID string, args any) (any, error) {
		a := args.(*js.Object)
		startDate, _ := a.Get("startDate").(string)
		endDate, _ := a.Get("endDate").(string)
		if refused := guardDateRange(startDate, endDate); refused != nil {
			return refused, nil
		}
		return load(ctx, userID, startDate, endDate)
	}
}

func getDailyBreakdown(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	startDate, _ := a.Get("startDate").(string)
	endDate, _ := a.Get("endDate").(string)
	if refused := guardDateRange(startDate, endDate); refused != nil {
		return refused, nil
	}
	days, err := stats.DailyBreakdown(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, wrap("get daily breakdown", err)
	}
	properties, err := dayproperties.Range(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, wrap("get daily breakdown", err)
	}
	byDate := map[string]dayproperties.Properties{}
	for _, p := range properties {
		byDate[p.Date] = p
	}
	out := make([]any, len(days))
	for i, d := range days {
		row := plain(d).(*js.Object)
		p := byDate[d.Date]
		if p.WaterMl != nil {
			row.Set("waterMl", float64(*p.WaterMl))
		}
		if p.ActivityCalories != nil {
			row.Set("activityCalories", float64(*p.ActivityCalories))
		}
		if p.ActivityNote != nil && *p.ActivityNote != "" {
			row.Set("activityNote", *p.ActivityNote)
		}
		out[i] = row
	}
	return out, nil
}

func getTopFoods(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	days, limit, sort := 7.0, 10.0, "count"
	if v, ok := a.Get("days").(float64); ok {
		days = v
	}
	if v, ok := a.Get("limit").(float64); ok {
		limit = v
	}
	if v, ok := a.Get("sort").(string); ok {
		sort = v
	}
	return stats.TopFoods(ctx, userID, int(days), int(limit), sort)
}

func getCalendarStats(ctx context.Context, userID string, args any) (any, error) {
	month, _ := args.(*js.Object).Get("month").(string)
	year, number := js.ParseInt(month[:4]), js.ParseInt(month[5:])
	calendar, err := stats.Calendar(ctx, userID, int(year), int(number)-1)
	if err != nil {
		return nil, wrap("get calendar stats", err)
	}
	return calendar, nil
}

func getStreaks(ctx context.Context, userID string, _ any) (any, error) {
	return stats.Streaks(ctx, userID)
}

func getMaintenanceCalories(ctx context.Context, userID string, args any) (any, error) {
	const op = "get maintenance calories"
	a := args.(*js.Object)
	endDate, given := a.Get("endDate").(string)
	if !given {
		var err error
		if endDate, err = todayForUser(ctx, userID); err != nil {
			return nil, wrap(op, err)
		}
	}
	startDate, given := a.Get("startDate").(string)
	if !given {
		var err error
		if startDate, err = shiftDate(endDate, -27); err != nil {
			return nil, wrap(op, err)
		}
	}
	if refused := guardDateRange(startDate, endDate); refused != nil {
		return refused, nil
	}
	var muscleRatio *float64
	if v, ok := a.Get("muscleRatio").(float64); ok {
		muscleRatio = &v
	}
	report, failure, err := stats.Maintenance(ctx, userID, startDate, endDate, muscleRatio)
	switch {
	case err != nil:
		return nil, wrap(op, err)
	case failure != nil:
		return failure, nil
	}
	return report, nil
}
