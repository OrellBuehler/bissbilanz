// Package stats holds the statistics over the diary: averages, streaks, calendar,
// the series behind the insights and the nutrient reports.
package stats

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fasting"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

// shift is shiftDate for a day nobody has checked: the original throws a
// RangeError for one that cannot be read.
func shift(date string, days int) (string, error) {
	if _, ok := dates.Parse(date); !ok {
		return "", errors.New("Invalid time value")
	}
	return dates.Shift(date, days), nil
}

func today(ctx context.Context, userID string) (string, error) {
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return "", err
	}
	return dates.Today(zone)
}

func entryTotals(e foods.RangeEntry) nutrition.Totals {
	return nutrition.Totals{Calories: e.Calories, Protein: e.Protein, Carbs: e.Carbs, Fat: e.Fat, Fiber: e.Fiber}.Scale(e.Servings)
}

// totalsByDay keeps the days in the order their first entry came in.
type totalsByDay struct {
	order []string
	byDay map[string]nutrition.Totals
}

func groupByDay(entries []foods.RangeEntry) totalsByDay {
	g := totalsByDay{byDay: map[string]nutrition.Totals{}}
	for _, e := range entries {
		sum, seen := g.byDay[e.Date]
		if !seen {
			g.order = append(g.order, e.Date)
		}
		g.byDay[e.Date] = sum.Add(entryTotals(e))
	}
	return g
}

// ComputeAverages is computeAverages: a fasting day counts as a day without food.
func ComputeAverages(entries []foods.RangeEntry, fastingDays map[string]bool) nutrition.Totals {
	g := groupByDay(entries)
	days := make([]nutrition.Totals, 0, len(g.order))
	for _, date := range g.order {
		days = append(days, g.byDay[date])
	}
	for date := range fastingDays {
		if _, seen := g.byDay[date]; !seen {
			days = append(days, nutrition.Totals{})
		}
	}
	return analytics.AverageTotals(days)
}

type DayTotals struct {
	Date string `json:"date"`
	nutrition.Totals
}

// ComputeDailyBreakdown is computeDailyBreakdown: every day of the range, rounded.
func ComputeDailyBreakdown(entries []foods.RangeEntry, startDate, endDate string) []DayTotals {
	g := groupByDay(entries)
	result := []DayTotals{}
	current, okStart := dates.Parse(startDate)
	end, okEnd := dates.Parse(endDate)
	for okStart && okEnd && !current.After(end) {
		date := js.ISOString(current)[:10]
		result = append(result, DayTotals{date, g.byDay[date].Rounded()})
		current = current.AddDate(0, 0, 1)
	}
	return result
}

// CalendarDay is CalendarDay of utils/insights.ts.
type CalendarDay struct {
	Calories         float64      `json:"calories"`
	HasEntries       bool         `json:"hasEntries"`
	HasFast          js.Opt[bool] `json:"hasFast"`
	ActivityCalories js.Opt[int]  `json:"activityCalories"`
}

// CalendarDays is a Record<string, CalendarDay>: its keys keep the order they
// were added in.
type CalendarDays struct {
	order []string
	byDay map[string]*CalendarDay
}

func (d *CalendarDays) Get(date string) *CalendarDay { return d.byDay[date] }

func (d *CalendarDays) add(date string, day CalendarDay) *CalendarDay {
	d.order = append(d.order, date)
	d.byDay[date] = &day
	return &day
}

// Dates are the days in the order of the keys.
func (d *CalendarDays) Dates() []string { return d.order }

func (d *CalendarDays) AppendJSON(b []byte) []byte {
	o := js.NewObject()
	for _, date := range d.order {
		o.Set(date, d.byDay[date])
	}
	return js.AppendJSON(b, o)
}

type CalendarStats struct {
	Days       *CalendarDays `json:"days"`
	NotedDates []string      `json:"notedDates"`
}

// ComputeCalendarDays is computeCalendarDays.
func ComputeCalendarDays(entries []foods.RangeEntry) *CalendarDays {
	days := &CalendarDays{byDay: map[string]*CalendarDay{}}
	for _, e := range entries {
		day := days.byDay[e.Date]
		if day == nil {
			day = days.add(e.Date, CalendarDay{HasEntries: true})
		}
		day.Calories += entryTotals(e).Calories
	}
	for _, day := range days.byDay {
		day.Calories = js.Round(day.Calories)
	}
	return days
}

// MarkFastDays is markFastDays.
func MarkFastDays(days *CalendarDays, fasts []fasting.Session, zone string) (*CalendarDays, error) {
	for _, fast := range fasts {
		touched, err := day.FastLocalDates(day.CompletedFast{
			ID:          fast.ID,
			StartedAt:   js.ISOString(fast.StartedAt),
			EndedAt:     js.ISOString(fast.EndedAt),
			TargetHours: float64(fast.TargetHours),
		}, zone)
		if err != nil {
			return nil, err
		}
		for _, date := range touched {
			if d := days.byDay[date]; d != nil {
				d.HasFast = js.Some(true)
			} else {
				days.add(date, CalendarDay{HasFast: js.Some(true)})
			}
		}
	}
	return days, nil
}

// AttachActivityCalories is attachActivityCalories.
func AttachActivityCalories(days *CalendarDays, properties []dayproperties.Properties) *CalendarDays {
	for _, p := range properties {
		if d := days.byDay[p.Date]; d != nil && p.ActivityCalories != nil {
			d.ActivityCalories = js.Some(*p.ActivityCalories)
		}
	}
	return days
}

// FastsTouchingRange is listFastsTouchingRange.
func FastsTouchingRange(ctx context.Context, userID, startDate, endDate string) ([]fasting.Session, error) {
	from, err := shift(startDate, -8)
	if err != nil {
		return nil, err
	}
	to, err := shift(endDate, 1)
	if err != nil {
		return nil, err
	}
	limit := 500.0
	return fasting.List(ctx, userID, fasting.ListOptions{From: from + "T00:00:00Z", To: to + "T00:00:00Z", Limit: &limit})
}

func average(ctx context.Context, userID string, back int) (nutrition.Totals, error) {
	var none nutrition.Totals
	endDate, err := today(ctx, userID)
	if err != nil {
		return none, err
	}
	startDate, err := shift(endDate, -back)
	if err != nil {
		return none, err
	}
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
	if err != nil {
		return none, err
	}
	fastingDays, err := dayproperties.FastingDays(ctx, userID, startDate, endDate)
	if err != nil {
		return none, err
	}
	return ComputeAverages(entries, fastingDays), nil
}

// Weekly is getWeeklyStats.
func Weekly(ctx context.Context, userID string) (nutrition.Totals, error) {
	return average(ctx, userID, 6)
}

// Monthly is getMonthlyStats.
func Monthly(ctx context.Context, userID string) (nutrition.Totals, error) {
	return average(ctx, userID, 29)
}

type MealTotals struct {
	MealType string `json:"mealType"`
	nutrition.Totals
}

// A meal named like a property of every JavaScript object starts from that
// property instead of zero, and "__proto__" sets the prototype, not a key.
var prototypeKeys = []string{"constructor", "toString", "toLocaleString", "valueOf", "hasOwnProperty",
	"isPrototypeOf", "propertyIsEnumerable", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"}

// MealBreakdown is getMealBreakdown.
func MealBreakdown(ctx context.Context, userID, startDate, endDate string) ([]MealTotals, error) {
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
	if err != nil {
		return nil, err
	}
	order := []string{}
	groups := map[string]nutrition.Totals{}
	for _, e := range entries {
		key := e.MealType
		if key == "__proto__" {
			continue
		}
		sum, seen := groups[key]
		if !seen {
			order = append(order, key)
			if slices.Contains(prototypeKeys, key) {
				nan := js.ParseNumber("NaN")
				sum = nutrition.Totals{Calories: nan, Protein: nan, Carbs: nan, Fat: nan, Fiber: nan}
			}
		}
		groups[key] = sum.Add(entryTotals(e))
	}
	result := make([]MealTotals, len(order))
	for i, meal := range order {
		result[i] = MealTotals{meal, groups[meal].Rounded()}
	}
	slices.SortStableFunc(result, func(a, b MealTotals) int {
		ai := slices.Index(meals.DefaultMealTypes, a.MealType)
		bi := slices.Index(meals.DefaultMealTypes, b.MealType)
		switch {
		case ai != -1 && bi != -1:
			return ai - bi
		case ai != -1:
			return -1
		case bi != -1:
			return 1
		}
		return intl.LocaleCompare(a.MealType, b.MealType)
	})
	return result, nil
}

// Calendar is getCalendarStats; month runs from 0 to 11.
func Calendar(ctx context.Context, userID string, year, month int) (*CalendarStats, error) {
	if year < 1 {
		return nil, api.Fail(400, "Invalid month")
	}
	prefix := fmt.Sprintf("%04d-%02d-", year, month+1)
	// new Date(year, …) reads the years 1 to 99 as 1901 to 1999.
	full := year
	if year <= 99 {
		full += 1900
	}
	lastDay := time.Date(full, time.Month(month+2), 0, 0, 0, 0, 0, time.UTC).Day()
	startDate := prefix + "01"
	endDate := prefix + strconv.Itoa(lastDay)
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
	if err != nil {
		return nil, err
	}
	fasts, err := FastsTouchingRange(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	noted, err := dayproperties.NotedDays(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	properties, err := dayproperties.Range(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	days, err := MarkFastDays(ComputeCalendarDays(entries), fasts, zone)
	if err != nil {
		return nil, err
	}
	days.order = slices.DeleteFunc(days.order, func(date string) bool {
		out := js.Compare(date, startDate) < 0 || js.Compare(date, endDate) > 0
		if out {
			delete(days.byDay, date)
		}
		return out
	})
	return &CalendarStats{AttachActivityCalories(days, properties), noted}, nil
}

// DailyBreakdown is getDailyBreakdown.
func DailyBreakdown(ctx context.Context, userID, startDate, endDate string) ([]DayTotals, error) {
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
	if err != nil {
		return nil, err
	}
	return ComputeDailyBreakdown(entries, startDate, endDate), nil
}

type StreakCounts struct {
	CurrentStreak int `json:"currentStreak"`
	LongestStreak int `json:"longestStreak"`
}

// Streaks is getStreaks.
func Streaks(ctx context.Context, userID string) (StreakCounts, error) {
	var none StreakCounts
	todayStr, err := today(ctx, userID)
	if err != nil {
		return none, err
	}
	since, err := shift(todayStr, -730)
	if err != nil {
		return none, err
	}
	logged, err := db.All[string](ctx, app.DB(), db.F(`
		select distinct date from food_entries where (food_entries.user_id = ? and food_entries.date >= ?)
		order by food_entries.date desc`, userID, since))
	if err != nil || len(logged) == 0 {
		return none, err
	}
	previous := func(date string) (string, error) { return shift(date, -1) }
	yesterday, err := previous(todayStr)
	if err != nil {
		return none, err
	}
	current := 0
	if logged[0] == todayStr || logged[0] == yesterday {
		expected := logged[0]
		for _, d := range logged {
			if d == expected {
				current++
				if expected, err = previous(expected); err != nil {
					return none, err
				}
			} else if js.Compare(d, expected) < 0 {
				break
			}
		}
	}
	longest, run := 1, 1
	for i := 1; i < len(logged); i++ {
		before, err := previous(logged[i-1])
		if err != nil {
			return none, err
		}
		if logged[i] == before {
			run++
			longest = max(longest, run)
		} else {
			run = 1
		}
	}
	return StreakCounts{current, longest}, nil
}

type TopFood struct {
	FoodID   *string `json:"foodId"`
	RecipeID *string `json:"recipeId"`
	FoodName string  `json:"foodName"`
	Count    int     `json:"count"`
	nutrition.Totals
}

func macro(t nutrition.Totals, sort string) float64 {
	switch sort {
	case "protein":
		return t.Protein
	case "carbs":
		return t.Carbs
	case "fat":
		return t.Fat
	case "fiber":
		return t.Fiber
	}
	return t.Calories
}

// TopFoods is getTopFoods; sort is "count" or a macro.
func TopFoods(ctx context.Context, userID string, days, limit int, sort string) ([]TopFood, error) {
	endDate, err := today(ctx, userID)
	if err != nil {
		return nil, err
	}
	startDate, err := shift(endDate, -(days - 1))
	if err != nil {
		return nil, err
	}
	// How often something was logged is about foods, so supplements stay out of
	// it. What a macro came from is not.
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, sort == "count")
	if err != nil {
		return nil, err
	}
	groups := []*TopFood{}
	byKey := map[string]*TopFood{}
	for _, e := range entries {
		name := "unknown"
		if e.FoodName != nil {
			name = *e.FoodName
		}
		var key string
		switch {
		case e.FoodID != nil:
			key = *e.FoodID
		case e.RecipeID != nil && *e.RecipeID != "":
			key = "recipe:" + *e.RecipeID
		default:
			key = "quick:" + name
		}
		g := byKey[key]
		if g == nil {
			if e.FoodName == nil {
				name = "Unknown"
			}
			g = &TopFood{FoodID: e.FoodID, RecipeID: e.RecipeID, FoodName: name}
			byKey[key] = g
			groups = append(groups, g)
		}
		g.Count++
		g.Totals = g.Totals.Add(entryTotals(e))
	}
	slices.SortStableFunc(groups, func(a, b *TopFood) int {
		if sort == "count" {
			return b.Count - a.Count
		}
		switch d := macro(b.Totals, sort) - macro(a.Totals, sort); {
		case d > 0:
			return 1
		case d < 0:
			return -1
		}
		return 0
	})
	result := []TopFood{}
	for _, g := range groups {
		if len(result) == limit {
			break
		}
		if sort != "count" && !(macro(g.Totals, sort) > 0) {
			continue
		}
		top := *g
		top.Totals = g.Totals.Scale(1 / float64(g.Count)).Rounded()
		result = append(result, top)
	}
	return result, nil
}

// Maintenance is the report of /api/maintenance; a nil ratio is the default. One
// of report and failure is nil.
func Maintenance(ctx context.Context, userID, startDate, endDate string, muscleRatio *float64) (*analytics.MaintenanceReport, *analytics.MaintenanceError, error) {
	entries, err := foods.ListByDateRange(ctx, userID, startDate, endDate, false)
	if err != nil {
		return nil, nil, err
	}
	weights, err := weight.InRange(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, nil, err
	}
	fastingDays, err := dayproperties.FastingDays(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, nil, err
	}
	input := analytics.MaintenanceReportInput{StartDate: startDate, EndDate: endDate, MuscleRatio: muscleRatio}
	for _, entry := range entries {
		input.Entries = append(input.Entries, analytics.MaintenanceEntry{Date: entry.Date, Calories: &entry.Calories, Servings: entry.Servings})
	}
	for _, w := range weights {
		input.Weights = append(input.Weights, analytics.MaintenanceWeight{WeightKg: w.WeightKg, EntryDate: w.EntryDate})
	}
	for date := range fastingDays {
		input.FastingDays = append(input.FastingDays, date)
	}
	slices.Sort(input.FastingDays)
	report, failure := analytics.BuildMaintenanceReport(input)
	return report, failure, nil
}
