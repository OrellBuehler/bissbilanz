package stats

import (
	"regexp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// optional is searchParams.get: null without the parameter.
func optional(e *web.Event, name string) any {
	if v, ok := e.Query().Get(name); ok {
		return v
	}
	return nil
}

// dateRange is parseAnalyticsParams.
func dateRange(e *web.Event) (string, string, error) {
	data, invalid := zod.ParseInto[struct {
		StartDate string `json:"startDate"`
		EndDate   string `json:"endDate"`
	}]("analyticsDateRangeSchema", js.NewObject("startDate", optional(e, "startDate"), "endDate", optional(e, "endDate")))
	if invalid != nil {
		return "", "", api.Fail(400, "Invalid date range parameters")
	}
	return data.StartDate, data.EndDate, nil
}

func series[T any](load func(e *web.Event, userID, startDate, endDate string) ([]T, error)) web.Methods {
	return web.Methods{GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
		startDate, endDate, err := dateRange(e)
		if err != nil {
			return nil, err
		}
		data, err := load(e, userID, startDate, endDate)
		if err != nil {
			return nil, err
		}
		return web.JSON(js.NewObject("data", data)), nil
	})}
}

func get(h func(e *web.Event, userID string) (any, error)) web.Methods {
	return web.Methods{GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
		body, err := h(e, userID)
		if err != nil {
			return nil, err
		}
		return web.JSON(body), nil
	})}
}

// window reads a whole number within 1 and max, fallback without one.
func window(e *web.Event, name string, fallback, max float64) int {
	v := fallback
	if text, ok := e.Query().Get(name); ok {
		if parsed := js.ParseInt(text); parsed == parsed {
			v = parsed
		}
	}
	switch {
	case v < 1:
		return 1
	case v > max:
		return int(max)
	}
	return int(v)
}

var monthForm = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}$`)

var topFoodsSorts = []string{"count", "calories", "protein", "carbs", "fat", "fiber"}

func Routes(r *web.Router) {
	r.Handle("/api/stats/weekly", get(func(e *web.Event, userID string) (any, error) {
		totals, err := Weekly(e.Ctx(), userID)
		return js.NewObject("stats", totals), err
	}))
	r.Handle("/api/stats/monthly", get(func(e *web.Event, userID string) (any, error) {
		totals, err := Monthly(e.Ctx(), userID)
		return js.NewObject("stats", totals), err
	}))
	r.Handle("/api/stats/streaks", get(func(e *web.Event, userID string) (any, error) {
		return Streaks(e.Ctx(), userID)
	}))
	r.Handle("/api/stats/top-foods", get(func(e *web.Event, userID string) (any, error) {
		days := window(e, "days", 7, 90)
		limit := window(e, "limit", 10, 50)
		sort := e.Query().Value("sort")
		if !slices.Contains(topFoodsSorts, sort) {
			sort = "count"
		}
		data, err := TopFoods(e.Ctx(), userID, days, limit, sort)
		return js.NewObject("data", data), err
	}))
	r.Handle("/api/stats/calendar", get(calendar))
	r.Handle("/api/stats/daily", get(daily))
	r.Handle("/api/stats/meal-breakdown", web.Methods{GET: api.Authed(mealBreakdown)})

	r.Handle("/api/analytics/food-diversity", series(func(e *web.Event, userID, from, to string) ([]DiversityEntry, error) {
		return FoodDiversity(e.Ctx(), userID, from, to)
	}))
	r.Handle("/api/analytics/meal-timing", series(func(e *web.Event, userID, from, to string) ([]MealTimingEntry, error) {
		return MealTiming(e.Ctx(), userID, from, to)
	}))
	r.Handle("/api/analytics/nutrients-daily", series(func(e *web.Event, userID, from, to string) ([]DailyNutrients, error) {
		return DailyNutrientTotals(e.Ctx(), userID, from, to)
	}))
	r.Handle("/api/analytics/nutrients-extended", series(func(e *web.Event, userID, from, to string) ([]ExtendedEntry, error) {
		return ExtendedNutrientEntries(e.Ctx(), userID, from, to)
	}))
	r.Handle("/api/analytics/sleep-food", series(func(e *web.Event, userID, from, to string) ([]SleepFoodDay, error) {
		return SleepFoodCorrelation(e.Ctx(), userID, from, to, "")
	}))
	r.Handle("/api/analytics/weight-food", series(func(e *web.Event, userID, from, to string) ([]WeightFoodPoint, error) {
		return WeightFoodSeries(e.Ctx(), userID, from, to)
	}))
	r.Handle("/api/analytics/nutrient-gaps", get(nutrientGaps))
	r.Handle("/api/maintenance", web.Methods{GET: api.Authed(maintenance)})
}

func calendar(e *web.Event, userID string) (any, error) {
	month := e.Query().Value("month")
	if !monthForm.MatchString(month) {
		return nil, api.Fail(400, "month parameter required (format: YYYY-MM)")
	}
	year := int(js.ParseInt(month[:4]))
	m := int(js.ParseInt(month[5:])) - 1
	if m < 0 || m > 11 {
		return nil, api.Fail(400, "Invalid month")
	}
	return Calendar(e.Ctx(), userID, year, m)
}

func daily(e *web.Event, userID string) (any, error) {
	startDate, endDate, err := dateRange(e)
	if err != nil {
		return nil, err
	}
	ctx := e.Ctx()
	breakdown, err := DailyBreakdown(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	properties, err := dayproperties.Range(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	prefs, err := preferences.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	activity := map[string]*int{}
	for _, p := range properties {
		activity[p.Date] = p.ActivityCalories
	}
	type row struct {
		DayTotals
		ActivityCalories *int `json:"activityCalories"`
	}
	data := make([]row, len(breakdown))
	for i, d := range breakdown {
		data[i] = row{d, activity[d.Date]}
	}
	var macroGoals any
	if stored != nil {
		macroGoals = js.NewObject("calorieGoal", stored.CalorieGoal, "proteinGoal", stored.ProteinGoal,
			"carbGoal", stored.CarbGoal, "fatGoal", stored.FatGoal, "fiberGoal", stored.FiberGoal)
	}
	defaults := preferences.Default()
	adjustment, percent := defaults.Get("activityGoalAdjustment"), defaults.Get("activityCreditPercent")
	if prefs != nil {
		adjustment, percent = prefs.ActivityGoalAdjustment, prefs.ActivityCreditPercent
	}
	return js.NewObject("data", data, "goals", macroGoals,
		"activityGoalAdjustment", adjustment, "activityCreditPercent", percent), nil
}

func mealBreakdown(e *web.Event, userID string) (*web.Response, error) {
	query := e.Query()
	date, from, to := query.Value("date"), query.Value("startDate"), query.Value("endDate")
	var start, end string
	var err error
	switch {
	case date != "":
		if start, err = api.Date(date, "date"); err != nil {
			return nil, err
		}
		end = start
	case from != "" && to != "":
		if start, err = api.Date(from, "startDate"); err != nil {
			return nil, err
		}
		if end, err = api.Date(to, "endDate"); err != nil {
			return nil, err
		}
	default:
		return web.JSONStatus(400, api.ErrorBody("date or startDate+endDate required")), nil
	}
	data, err := MealBreakdown(e.Ctx(), userID, start, end)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("data", data)), nil
}

const gapWindowDays = 30

func nutrientGaps(e *web.Event, userID string) (any, error) {
	raw := js.NewObject()
	for _, key := range []string{"startDate", "endDate", "biologicalSex", "minCoverage"} {
		if v, ok := e.Query().Get(key); ok {
			raw.Set(key, v)
		}
	}
	params, invalid := zod.ParseInto[struct {
		StartDate     *string  `json:"startDate"`
		EndDate       *string  `json:"endDate"`
		BiologicalSex *string  `json:"biologicalSex"`
		MinCoverage   *float64 `json:"minCoverage"`
	}]("nutrientGapsQuerySchema", raw)
	if invalid != nil {
		return nil, api.Fail(400, "Invalid nutrient gap parameters")
	}
	if params.StartDate != nil && params.EndDate != nil {
		if js.Compare(*params.StartDate, *params.EndDate) > 0 {
			return nil, api.Fail(400, "startDate must be before or equal to endDate")
		}
		start, okStart := js.ParseDate(*params.StartDate)
		end, okEnd := js.ParseDate(*params.EndDate)
		if okStart && okEnd && js.Millis(end)-js.Millis(start) > 366*24*60*60*1000 {
			return nil, api.Fail(400, "Date range must not exceed 366 days")
		}
	}
	ctx := e.Ctx()
	var endDate, startDate string
	var err error
	if params.EndDate != nil {
		endDate = *params.EndDate
	} else if endDate, err = today(ctx, userID); err != nil {
		return nil, err
	}
	if params.StartDate != nil {
		startDate = *params.StartDate
	} else if startDate, err = shift(endDate, -(gapWindowDays - 1)); err != nil {
		return nil, err
	}

	entries, err := RdaEntries(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	settings, err := NutrientReferenceSettings(ctx, userID)
	if err != nil {
		return nil, err
	}
	sex, source := settings.BiologicalSex, "unknown"
	if sex != "" {
		source = "preference"
	}
	if params.BiologicalSex != nil {
		sex, source = *params.BiologicalSex, "argument"
	}
	coverage := float64(analytics.MinNutrientCoverage)
	if params.MinCoverage != nil {
		coverage = *params.MinCoverage
	}
	var gapGoals GapGoals
	if stored != nil {
		gapGoals = GapGoals{Fiber: &stored.FiberGoal, Sodium: stored.SodiumGoal}
	}
	report := BuildGapReport(GapInput{
		Entries: entries, Sex: sex, ReferenceSettings: settings, Goals: gapGoals,
		MinCoverage: coverage, TopContributors: 3, StartDate: startDate, EndDate: endDate,
	})
	return struct {
		GapReport
		BiologicalSexSource string `json:"biologicalSexSource"`
	}{report, source}, nil
}

func maintenance(e *web.Event, userID string) (*web.Response, error) {
	query := e.Query()
	startRaw, endRaw, ratioRaw := query.Value("startDate"), query.Value("endDate"), query.Value("muscleRatio")
	if startRaw == "" || endRaw == "" {
		return nil, api.Fail(400, "startDate and endDate parameters are required")
	}
	startDate, invalid := zod.ParseInto[string]("maintenanceDateSchema", startRaw)
	if invalid != nil {
		return nil, api.Fail(400, "startDate must be in YYYY-MM-DD format")
	}
	endDate, invalid := zod.ParseInto[string]("maintenanceDateSchema", endRaw)
	if invalid != nil {
		return nil, api.Fail(400, "endDate must be in YYYY-MM-DD format")
	}
	ratio := analytics.DefaultMuscleRatio
	if ratioRaw != "" {
		if ratio, invalid = zod.ParseInto[float64]("maintenanceMuscleRatioSchema", ratioRaw); invalid != nil {
			return nil, api.Fail(400, "muscleRatio must be a number between 0 and 1")
		}
	}

	report, failure, err := Maintenance(e.Ctx(), userID, startDate, endDate, &ratio)
	switch {
	case err != nil:
		return nil, err
	case failure == nil:
		return web.JSON(report), nil
	case failure.Code == "insufficient_data":
		return web.JSONStatus(400, failure), nil
	}
	return nil, api.Fail(400, failure.Message)
}
