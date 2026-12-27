package mcp

import (
	"context"
	"slices"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/planner"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/stats"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

func init() {
	Register(
		Tool{"get_nutrient_gaps", getNutrientGaps},
		Tool{"find_nutrient_sources", findNutrientSources},
		Tool{"get_meal_plan_context", getMealPlanContext},
		Tool{"get_extended_nutrients", rangeTool(stats.ExtendedNutrientEntries)},
		Tool{"get_daily_nutrients", rangeTool(stats.DailyNutrientTotals)},
	)
}

const (
	niacinIntakeNote  = "Niacin (vitaminB3) is judged as estimated niacin equivalents (niacin + protein in g / 6), as both reference tables are in niacin equivalents: avgIntake is the logged niacin, assessedIntake the estimate that pct, verdict and deficitPerDay come from."
	niacinSourcesNote = "Niacin (vitaminB3): the shortfall is in estimated niacin equivalents (niacin + protein in g / 6), but candidates are ranked by their preformed niacin per serving, so protein-rich foods close more of it than their amount shows."
)

// gapReport is gapReportFor over entries the caller has read. sexOverride is
// nil without the argument.
func gapReport(ctx context.Context, userID, startDate, endDate string, entries []stats.RdaEntry,
	sexOverride any, minCoverage float64, topContributors int) (stats.GapReport, string, error) {
	var none stats.GapReport
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return none, "", err
	}
	settings, err := stats.NutrientReferenceSettings(ctx, userID)
	if err != nil {
		return none, "", err
	}
	sex, source := settings.BiologicalSex, "unknown"
	if sex != "" {
		source = "preference"
	}
	if override, ok := sexOverride.(string); ok {
		sex, source = override, "argument"
	}
	var gapGoals stats.GapGoals
	if stored != nil {
		gapGoals = stats.GapGoals{Fiber: &stored.FiberGoal, Sodium: stored.SodiumGoal}
	}
	return stats.BuildGapReport(stats.GapInput{
		Entries: entries, Sex: sex, ReferenceSettings: settings, Goals: gapGoals,
		MinCoverage: minCoverage, TopContributors: topContributors, StartDate: startDate, EndDate: endDate,
	}), source, nil
}

func getNutrientGaps(ctx context.Context, userID string, args any) (any, error) {
	const op = "get nutrient gaps"
	a := args.(*js.Object)
	startDate, endDate, err := resolveWindow(ctx, userID, a.Get("startDate"), a.Get("endDate"), gapWindowDays)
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
	coverage, top := float64(analytics.MinNutrientCoverage), 3
	if v, ok := a.Get("minCoverage").(float64); ok {
		coverage = v
	}
	if v, ok := a.Get("topContributors").(float64); ok {
		top = int(v)
	}
	report, source, err := gapReport(ctx, userID, startDate, endDate, entries, a.Get("biologicalSex"), coverage, top)
	if err != nil {
		return nil, wrap(op, err)
	}
	if a.Get("includeAdequate") == false {
		report.Nutrients = slices.DeleteFunc(report.Nutrients, func(row stats.GapRow) bool {
			return row.Verdict == analytics.LikelyAdequate
		})
	}
	return struct {
		stats.GapReport
		BiologicalSexSource string `json:"biologicalSexSource"`
	}{report, source}, nil
}

func rdaEntry(key string) (analytics.RDAEntry, bool) {
	i := slices.IndexFunc(analytics.RDAValues, func(e analytics.RDAEntry) bool { return e.NutrientKey == key })
	if i < 0 {
		return analytics.RDAEntry{}, false
	}
	return analytics.RDAValues[i], true
}

func findNutrientSources(ctx context.Context, userID string, args any) (any, error) {
	const op = "find nutrient sources"
	a := args.(*js.Object)
	var requested, unknown []string
	list, _ := a.Get("nutrients").([]any)
	for _, item := range list {
		key, _ := item.(string)
		requested = append(requested, key)
		if _, ok := rdaEntry(key); !ok {
			unknown = append(unknown, key)
		}
	}
	if len(unknown) > 0 {
		valid := make([]string, len(analytics.RDAValues))
		for i, e := range analytics.RDAValues {
			valid[i] = e.NutrientKey
		}
		return js.NewObject("error", "Unknown nutrient key(s): "+strings.Join(unknown, ", ")+". Valid keys: "+strings.Join(valid, ", ")), nil
	}

	startDate, endDate, err := resolveWindow(ctx, userID, nil, nil, gapWindowDays)
	if err != nil {
		return nil, wrap(op, err)
	}
	entries, err := stats.RdaEntries(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, wrap(op, err)
	}
	report, _, err := gapReport(ctx, userID, startDate, endDate, entries, nil, analytics.MinNutrientCoverage, 0)
	if err != nil {
		return nil, wrap(op, err)
	}
	byKey := map[string]stats.GapRow{}
	for _, row := range report.Nutrients {
		byKey[row.Key] = row
	}

	deficits, _ := a.Get("deficits").(*js.Object)
	gaps := []stats.ScoringGap{}
	var unmeasured []string
	for _, key := range requested {
		var override float64
		var overridden bool
		if deficits != nil {
			override, overridden = deficits.Get(key).(float64)
		}
		row, measured := byKey[key]
		if !measured {
			// No intake data, so no measured shortfall: the given deficit is the
			// whole target.
			rda, ok := rdaEntry(key)
			if !ok || !overridden {
				unmeasured = append(unmeasured, key)
				continue
			}
			gaps = append(gaps, stats.ScoringGap{Key: key, Unit: rda.Unit, Label: rda.Label,
				DeficitPerDay: override, Target: override, DeficitFraction: 1})
			continue
		}
		deficit := row.DeficitPerDay
		if overridden {
			deficit = override
		}
		gaps = append(gaps, stats.ScoringGap{Key: row.Key, Unit: row.Unit, Label: row.Label,
			DeficitPerDay: deficit, Target: row.Target, DeficitFraction: min(1, max(0, 1-row.Pct/100))})
	}

	targeted := []stats.ScoringGap{}
	for _, gap := range gaps {
		if gap.DeficitPerDay > 0 {
			targeted = append(targeted, gap)
		}
	}
	if len(targeted) == 0 {
		note := "None of the requested nutrients is currently short, so there is nothing to close."
		if len(unmeasured) > 0 {
			note = "No intake data for " + strings.Join(unmeasured, ", ") + " — pass an explicit deficit to rank sources for them."
		}
		return js.NewObject("nutrients", gaps, "avgCalories", report.AvgCalories, "referenceSet", report.ReferenceSet,
			"candidates", []any{}, "notes", []string{note}), nil
	}

	options := stats.CandidateOptions{
		ExcludeFoods:   a.Get("includeFoods") == false,
		ExcludeRecipes: a.Get("includeRecipes") == false,
	}
	options.CatalogQuery, _ = a.Get("catalogQuery").(string)
	for _, gap := range targeted {
		options.Keys = append(options.Keys, gap.Key)
	}
	candidates, err := stats.NutrientCandidates(ctx, userID, options)
	if err != nil {
		return nil, wrap(op, err)
	}
	scored := stats.ScoreCandidates(candidates, targeted, stats.ScoringContext{AvgCalories: report.AvgCalories, Today: endDate})
	limit := 10
	if v, ok := a.Get("limit").(float64); ok {
		limit = int(v)
	}
	scored = scored[:min(limit, len(scored))]

	notes := []string{}
	if slices.ContainsFunc(targeted, func(gap stats.ScoringGap) bool { return gap.Key == analytics.NiacinKey }) {
		notes = append(notes, niacinSourcesNote)
	}
	if slices.ContainsFunc(scored, func(c stats.ScoredCandidate) bool { return c.Kind == "catalog" }) {
		notes = append(notes, "Catalog results are not in the user’s food database yet — create them with create_food before logging.")
	}
	if len(unmeasured) > 0 {
		notes = append(notes, "No intake data for "+strings.Join(unmeasured, ", ")+"; they were skipped.")
	}
	return js.NewObject("nutrients", targeted, "avgCalories", report.AvgCalories, "referenceSet", report.ReferenceSet,
		"candidates", scored, "notes", notes), nil
}

// shorten keeps the names of the plan context small.
func shorten(name string) string {
	if js.Len(name) > 80 {
		return js.Slice(name, 0, 77) + "..."
	}
	return name
}

func getMealPlanContext(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	out, err := mealPlanContext(ctx, userID, a)
	if err != nil {
		return nil, wrap("get meal plan context", err)
	}
	return out, nil
}

func mealPlanContext(ctx context.Context, userID string, a *js.Object) (*js.Object, error) {
	number := func(key string, fallback int) int {
		if v, ok := a.Get(key).(float64); ok {
			return int(v)
		}
		return fallback
	}
	analysisDays := number("analysisDays", gapWindowDays)
	startDate, endDate, err := resolveWindow(ctx, userID, nil, nil, analysisDays)
	if err != nil {
		return nil, err
	}
	maxFoods, maxRecipes := number("maxFoods", 40), number("maxRecipes", 20)
	maxGapNutrients, planDays := number("maxGapNutrients", 8), number("planDays", 7)

	nutrientEntries, err := stats.RdaEntries(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	report, _, err := gapReport(ctx, userID, startDate, endDate, nutrientEntries, nil, analytics.MinNutrientCoverage, 0)
	if err != nil {
		return nil, err
	}
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	maintenance, failure, err := stats.Maintenance(ctx, userID, startDate, endDate, nil)
	if err != nil {
		return nil, err
	}
	latest, err := weight.Latest(ctx, userID)
	if err != nil {
		return nil, err
	}
	favoriteFoods, err := foods.ListFavoriteFoods(ctx, userID, 15)
	if err != nil {
		return nil, err
	}
	favoriteRecipes, err := foods.ListFavoriteRecipes(ctx, userID, 10)
	if err != nil {
		return nil, err
	}
	topFoods, err := stats.TopFoods(ctx, userID, analysisDays, maxFoods, "count")
	if err != nil {
		return nil, err
	}
	recipeLimit := float64(maxRecipes)
	recipes, err := foods.ListRecipes(ctx, userID, foods.ListRecipesOptions{Limit: &recipeLimit})
	if err != nil {
		return nil, err
	}
	mealTypes, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, err
	}
	dailyTotals, err := stats.DailyNutrientTotals(ctx, userID, startDate, endDate)
	if err != nil {
		return nil, err
	}
	planEnd, err := shiftDate(endDate, planDays)
	if err != nil {
		return nil, err
	}
	planned, err := planner.List(ctx, userID, endDate, planEnd)
	if err != nil {
		return nil, err
	}
	patterns, err := eatingPatterns(nutrientEntries, dailyTotals, zone, latest)
	if err != nil {
		return nil, err
	}

	priority := []any{}
	intakeNote := false
	for _, row := range report.Nutrients {
		if row.Verdict == analytics.LikelyAdequate || len(priority) == maxGapNutrients {
			continue
		}
		item := js.NewObject("key", row.Key, "label", row.Label, "unit", row.Unit, "avgIntake", row.AvgIntake)
		if row.IntakeBasis.Set {
			item.Set("assessedIntake", row.AssessedIntake.V).Set("intakeBasis", row.IntakeBasis.V)
			intakeNote = true
		}
		if row.LowerBound.V {
			item.Set("lowerBound", true)
		}
		item.Set("target", row.Target).Set("pct", row.Pct).Set("verdict", row.Verdict).Set("deficitPerDay", row.DeficitPerDay)
		priority = append(priority, item)
	}
	unmeasured := []string{}
	for _, row := range report.Unmeasured {
		unmeasured = append(unmeasured, row.Key)
	}

	out := js.NewObject("today", endDate, "timeZone", zone, "planDays", float64(planDays))
	if len(planned) > 0 {
		meals := make([]any, len(planned))
		for i, meal := range planned {
			meals[i] = js.NewObject("id", meal.ID, "date", meal.Date, "mealType", meal.MealType, "name", meal.Name,
				"servings", meal.Servings, "people", meal.People)
		}
		out.Set("plannedMeals", meals)
	}
	var latestKg any
	if latest != nil {
		latestKg = latest.WeightKg
	}
	out.Set("goals", stored)
	if failure != nil {
		out.Set("maintenance", failure)
	} else {
		out.Set("maintenance", maintenance)
	}
	out.Set("latestWeightKg", latestKg).Set("biologicalSex", report.BiologicalSex)
	out.Set("gaps", js.NewObject(
		"window", js.NewObject("startDate", startDate, "endDate", endDate, "days", float64(report.Days)),
		"referenceSet", report.ReferenceSet,
		"priority", priority,
		"unmeasuredKeys", unmeasured,
		"adequateCount", float64(report.Summary.LikelyAdequate),
	))
	out.Set("patterns", js.NewObject(
		"avgFirstMealTime", patterns.MealTiming.AvgFirstMealTime,
		"avgLastMealTime", patterns.MealTiming.AvgLastMealTime,
		"avgWindowMinutes", patterns.MealTiming.AvgWindowMinutes,
		"mealRegularityScore", patterns.MealRegularity.OverallScore,
		"frontLoadingPct", patterns.CalorieFrontLoading.AvgMorningPct,
		"proteinThresholdG", patterns.ProteinThresholdG,
		"avgUniqueFoodsPerWeek", patterns.FoodDiversity.AvgUniqueFoodsPerWeek,
	))
	out.Set("mealSlots", patterns.MealSlots[:min(8, len(patterns.MealSlots))])

	foodList := make([]any, len(favoriteFoods))
	for i, f := range favoriteFoods {
		foodList[i] = js.NewObject("id", f.ID, "name", shorten(f.Name), "calories", f.Calories, "protein", f.Protein)
	}
	recipeList := make([]any, len(favoriteRecipes))
	for i, r := range favoriteRecipes {
		recipeList[i] = js.NewObject("id", r.ID, "name", shorten(r.Name))
	}
	out.Set("favorites", js.NewObject("foods", foodList, "recipes", recipeList))

	top := make([]any, len(topFoods))
	for i, f := range topFoods {
		top[i] = js.NewObject("foodId", f.FoodID, "recipeId", f.RecipeID, "name", shorten(f.FoodName),
			"count", float64(f.Count), "calories", f.Calories, "protein", f.Protein)
	}
	out.Set("topFoods", top)

	all := make([]any, len(recipes.Items))
	for i, r := range recipes.Items {
		servings := r.TotalServings
		if servings == 0 {
			servings = 1
		}
		all[i] = js.NewObject("id", r.ID, "name", shorten(r.Name), "totalServings", r.TotalServings,
			"isFavorite", r.IsFavorite, "rating", r.Rating, "labels", r.Labels,
			"perServing", js.NewObject("calories", r.Calories/servings, "protein", r.Protein/servings,
				"carbs", r.Carbs/servings, "fat", r.Fat/servings, "fiber", r.Fiber/servings))
	}
	out.Set("recipes", all)

	notes := []string{
		strconv.Itoa(len(report.Unmeasured)) + " of " + strconv.Itoa(len(analytics.RDAValues)) +
			" reference nutrients have no usable data — treat them as unknown, not adequate.",
		"Recipes carry per-serving macros only; call get_recipe for ingredients.",
	}
	if intakeNote {
		notes = append(notes, niacinIntakeNote)
	}
	return out.Set("mealTypes", mealTypes).Set("notes", notes), nil
}
