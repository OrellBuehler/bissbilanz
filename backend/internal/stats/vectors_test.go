package stats

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func object(v any) *js.Object {
	o, _ := v.(*js.Object)
	if o == nil {
		return js.NewObject()
	}
	return o
}

func list(v any) []*js.Object {
	items, _ := v.([]any)
	out := make([]*js.Object, len(items))
	for i, item := range items {
		out[i] = object(item)
	}
	return out
}

func str(v any) string { s, _ := v.(string); return s }

func num(v any) float64 { f, _ := v.(float64); return f }

func optionalNumber(v any) *float64 {
	if f, ok := v.(float64); ok {
		return &f
	}
	return nil
}

func rdaEntries(v any) []RdaEntry {
	var out []RdaEntry
	for _, o := range list(v) {
		nutrients := map[string]float64{}
		values := object(o.Get("nutrients"))
		for _, key := range values.Keys() {
			if f, ok := values.Get(key).(float64); ok {
				nutrients[key] = f
			}
		}
		supplement, _ := o.Get("supplement").(bool)
		out = append(out, RdaEntry{
			Date: str(o.Get("date")), FoodID: text(o.Get("foodId")), RecipeID: text(o.Get("recipeId")),
			FoodName: str(o.Get("foodName")), Calories: num(o.Get("calories")), Protein: num(o.Get("protein")),
			Supplement: supplement, Nutrients: nutrients,
		})
	}
	return out
}

func dayTotals(o *js.Object) analytics.DayTotals {
	return analytics.DayTotals{Date: str(o.Get("date")), Calories: num(o.Get("calories")), Protein: num(o.Get("protein")),
		Carbs: num(o.Get("carbs")), Fat: num(o.Get("fat")), Fiber: num(o.Get("fiber"))}
}

func patternEntries(v any) []PatternEntry {
	var out []PatternEntry
	for _, o := range list(v) {
		supplement, _ := o.Get("supplement").(bool)
		out = append(out, PatternEntry{
			Date: str(o.Get("date")), MealType: str(o.Get("mealType")), EatenAt: str(o.Get("eatenAt")),
			Calories: num(o.Get("calories")), Protein: num(o.Get("protein")),
			FoodID: text(o.Get("foodId")), RecipeID: text(o.Get("recipeId")), FoodName: str(o.Get("foodName")),
			Supplement: supplement,
		})
	}
	return out
}

func TestVectors(t *testing.T) {
	vectors.Replay(t, "gapReport", func(args vectors.Args) (any, error) {
		in := object(args.Values()[0])
		goals, window := object(in.Get("goals")), object(in.Get("window"))
		custom, _ := in.Get("customReferences").(*js.Object)
		top := int(num(in.Get("topContributors")))
		return BuildGapReport(GapInput{
			Entries: rdaEntries(in.Get("entries")), Sex: str(in.Get("sex")),
			ReferenceSettings: ReferenceSettings{ReferenceSet: str(in.Get("referenceSet")), CustomReferences: custom},
			Goals:             GapGoals{optionalNumber(goals.Get("fiberGoal")), optionalNumber(goals.Get("sodiumGoal"))},
			MinCoverage:       num(in.Get("minCoverage")), TopContributors: top,
			StartDate: str(window.Get("startDate")), EndDate: str(window.Get("endDate")),
		}), nil
	})

	vectors.Replay(t, "scoring", func(args vectors.Args) (any, error) {
		values := args.Values()
		var candidates []Candidate
		for _, o := range list(values[0]) {
			favorite, _ := o.Get("isFavorite").(bool)
			candidates = append(candidates, Candidate{
				Kind: str(o.Get("kind")), ID: str(o.Get("id")), Name: str(o.Get("name")), Brand: text(o.Get("brand")),
				ServingSize: num(o.Get("servingSize")), ServingUnit: str(o.Get("servingUnit")),
				CaloriesPerServing: num(o.Get("caloriesPerServing")), Amounts: object(o.Get("amounts")),
				IsFavorite: favorite, TimesLogged: int(num(o.Get("timesLogged"))), LastLoggedDate: text(o.Get("lastLoggedDate")),
			})
		}
		var gaps []ScoringGap
		for _, o := range list(values[1]) {
			gaps = append(gaps, ScoringGap{
				Key: str(o.Get("key")), Unit: str(o.Get("unit")), Label: str(o.Get("label")),
				DeficitPerDay: num(o.Get("deficitPerDay")), Target: num(o.Get("target")),
				DeficitFraction: num(o.Get("deficitFraction")),
			})
		}
		ctx := object(values[2])
		return ScoreCandidates(candidates, gaps, ScoringContext{
			AvgCalories: num(ctx.Get("avgCalories")), Today: str(ctx.Get("today")),
			RecentDays: optionalNumber(ctx.Get("recentDays")),
		}), nil
	})

	vectors.Replay(t, "mealSlots", func(args vectors.Args) (any, error) {
		values := args.Values()
		return SummarizeMealSlots(patternEntries(values[0]), str(values[1]))
	})

	vectors.Replay(t, "patterns", func(args vectors.Args) (any, error) {
		in := object(args.Values()[0])
		input := PatternInput{
			Entries: patternEntries(in.Get("entries")), TimeZone: str(in.Get("timeZone")),
			BodyWeightKg: optionalNumber(in.Get("bodyWeightKg")),
		}
		for _, o := range list(in.Get("days")) {
			input.Days = append(input.Days, dayTotals(o))
		}
		if weeks := optionalNumber(in.Get("maxDiversityWeeks")); weeks != nil {
			n := int(*weeks)
			input.MaxDiversityWeeks = &n
		}
		return BuildEatingPatterns(input)
	})

	vectors.Replay(t, "log10", func(args vectors.Args) (any, error) {
		return js.Log10(num(args.Values()[0])), nil
	})
}
