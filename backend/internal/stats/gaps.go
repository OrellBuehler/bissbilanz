package stats

import (
	"cmp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Turns daily nutrient sums into a shortfall report. The adequacy judgement is
// AssessAdequacy, so the cut-point caveat stays in one place.

type Contributor struct {
	FoodID      *string `json:"foodId"`
	RecipeID    *string `json:"recipeId"`
	Name        string  `json:"name"`
	TotalAmount float64 `json:"totalAmount"`
	SharePct    float64 `json:"sharePct"`
	TimesLogged int     `json:"timesLogged"`
}

type GapRow struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Unit  string `json:"unit"`
	// AvgIntake is the mean amount logged. Niacin is preformed niacin; the
	// verdict used AssessedIntake.
	AvgIntake      float64         `json:"avgIntake"`
	AssessedIntake js.Opt[float64] `json:"assessedIntake"`
	IntakeBasis    js.Opt[string]  `json:"intakeBasis"`
	// LowerBound says that a supplement carried the nutrient but too little of the
	// food did, so the real intake is at least this.
	LowerBound      js.Opt[bool] `json:"lowerBound"`
	DaysMeasured    int          `json:"daysMeasured"`
	CoverageAvg     float64      `json:"coverageAvg"`
	Target          float64      `json:"target"`
	TargetLow       float64      `json:"targetLow"`
	TargetHigh      float64      `json:"targetHigh"`
	ReferenceType   string       `json:"referenceType"`
	ReferenceSource string       `json:"referenceSource"`
	// ReferenceSet is nil when the value is the user's own goal.
	ReferenceSet *string `json:"referenceSet"`
	Pct          float64 `json:"pct"`
	PctLow       float64 `json:"pctLow"`
	PctHigh      float64 `json:"pctHigh"`
	Verdict      string  `json:"verdict"`
	// DeficitPerDay is how far short, or for a ceiling how far over.
	DeficitPerDay   float64       `json:"deficitPerDay"`
	TopContributors []Contributor `json:"topContributors"`
}

type Unmeasured struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Unit  string `json:"unit"`
	// Reason is "no_data" or "low_coverage".
	Reason      string  `json:"reason"`
	CoverageAvg float64 `json:"coverageAvg"`
}

type GapSummary struct {
	LikelyInadequate int `json:"likelyInadequate"`
	Uncertain        int `json:"uncertain"`
	AboveLimit       int `json:"aboveLimit"`
	NoConclusion     int `json:"noConclusion"`
	DependsOnSex     int `json:"dependsOnSex"`
	LikelyAdequate   int `json:"likelyAdequate"`
	Unmeasured       int `json:"unmeasured"`
}

type GapReport struct {
	StartDate   string  `json:"startDate"`
	EndDate     string  `json:"endDate"`
	Days        int     `json:"days"`
	DaysLogged  int     `json:"daysLogged"`
	AvgCalories float64 `json:"avgCalories"`
	MinCoverage float64 `json:"minCoverage"`
	// BiologicalSex is nil when unknown.
	BiologicalSex *string      `json:"biologicalSex"`
	ReferenceSet  string       `json:"referenceSet"`
	Nutrients     []GapRow     `json:"nutrients"`
	Unmeasured    []Unmeasured `json:"unmeasured"`
	Summary       GapSummary   `json:"summary"`
}

// GapGoals are the two goals that replace a reference value.
type GapGoals struct{ Fiber, Sodium *float64 }

type GapInput struct {
	Entries []RdaEntry
	// Sex is "male", "female" or "".
	Sex string
	ReferenceSettings
	Goals              GapGoals
	MinCoverage        float64
	TopContributors    int
	StartDate, EndDate string
}

var severity = map[string]int{
	analytics.LikelyInadequate: 0,
	analytics.AboveLimit:       1,
	analytics.Uncertain:        2,
	analytics.DependsOnSex:     3,
	analytics.NoConclusion:     4,
	analytics.LikelyAdequate:   5,
}

func mean(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sum := 0.0
	for _, v := range values {
		sum += v
	}
	return sum / float64(len(values))
}

func goalOverride(key string, goals GapGoals) (float64, bool) {
	goal := map[string]*float64{"fiber": goals.Fiber, "sodium": goals.Sodium}[key]
	if goal == nil || !(*goal > 0) {
		return 0, false
	}
	return *goal, true
}

func contributors(entries []RdaEntry, key string, limit int) []Contributor {
	rows := []*Contributor{}
	byID := map[string]*Contributor{}
	out := []Contributor{}
	if limit <= 0 {
		return out
	}
	for _, e := range entries {
		v, ok := e.Nutrients[key]
		if !ok || v <= 0 {
			continue
		}
		id := e.FoodName
		if e.FoodID != nil {
			id = *e.FoodID
		} else if e.RecipeID != nil {
			id = *e.RecipeID
		}
		if existing := byID[id]; existing != nil {
			existing.TotalAmount += v
			existing.TimesLogged++
			continue
		}
		row := &Contributor{FoodID: e.FoodID, RecipeID: e.RecipeID, Name: e.FoodName, TotalAmount: v, TimesLogged: 1}
		byID[id] = row
		rows = append(rows, row)
	}
	total := 0.0
	for _, r := range rows {
		total += r.TotalAmount
	}
	slices.SortStableFunc(rows, func(a, b *Contributor) int { return cmp.Compare(b.TotalAmount, a.TotalAmount) })
	for _, r := range rows[:min(limit, len(rows))] {
		if total > 0 {
			r.SharePct = float64(float64(r.TotalAmount/total) * 100)
		}
		out = append(out, *r)
	}
	return out
}

func dailyAggregates(entries []RdaEntry) []analytics.DayAggregate {
	rows := make([]analytics.NutrientEntry, len(entries))
	for i, e := range entries {
		values := map[string]float64{"protein": e.Protein}
		for k, v := range e.Nutrients {
			values[k] = v
		}
		rows[i] = analytics.NutrientEntry{Date: e.Date, Calories: e.Calories, Values: values}
	}
	return analytics.AggregateEntriesByDay(rows, append(slices.Clone(rdaKeys), "protein"))
}

// BuildGapReport is buildNutrientGapReport.
func BuildGapReport(in GapInput) GapReport {
	referenceSet := analytics.NutrientReferenceSet(in.ReferenceSet)
	days := dailyAggregates(in.Entries)
	calories := make([]float64, len(days))
	logged := 0
	for i, d := range days {
		calories[i] = d.Calories
		if d.Calories > 0 {
			logged++
		}
	}
	avgCalories := mean(calories)
	supplemented := map[string]bool{}
	for _, e := range in.Entries {
		if !e.Supplement {
			continue
		}
		for key, v := range e.Nutrients {
			// NaN is falsy in the original.
			if v != 0 && v == v {
				supplemented[key] = true
			}
		}
	}

	report := GapReport{
		StartDate: in.StartDate, EndDate: in.EndDate, Days: len(days), DaysLogged: logged,
		AvgCalories: avgCalories, MinCoverage: in.MinCoverage, ReferenceSet: referenceSet,
		Nutrients: []GapRow{}, Unmeasured: []Unmeasured{},
	}
	if in.Sex != "" {
		report.BiologicalSex = &in.Sex
	}

	for _, rda := range analytics.NutrientReferenceTable(referenceSet, in.CustomReferences) {
		key := rda.NutrientKey
		// Fiber is a core macro: every logged day carries it.
		ungated := key == "fiber"
		intake := make([]analytics.IntakeDay, len(days))
		var coverages, logs []float64
		for i, d := range days {
			coverage := d.Coverage[key]
			var value *float64
			v, has := d.Values[key]
			if has {
				value = &v
			}
			intake[i] = analytics.IntakeDay{
				Value:    analytics.ReferenceIntake(key, value, d.Values["protein"]),
				Measured: ungated || coverage >= in.MinCoverage,
			}
			if intake[i].Value != nil {
				coverages = append(coverages, coverage)
			}
		}
		coverageAvg := mean(coverages)
		estimate, ok := analytics.EstimateIntake(intake, supplemented[key])
		if !ok {
			reason := "no_data"
			if len(coverages) > 0 {
				reason = "low_coverage"
			}
			report.Unmeasured = append(report.Unmeasured, Unmeasured{key, rda.Label, rda.Unit, reason, coverageAvg})
			continue
		}
		for i, d := range days {
			if estimate.LowerBound || (intake[i].Value != nil && intake[i].Measured) {
				logs = append(logs, d.Values[key])
			}
		}
		assessed := estimate.Avg

		row := GapRow{
			Key: key, Label: rda.Label, Unit: rda.Unit, AvgIntake: mean(logs),
			DaysMeasured: estimate.Days, CoverageAvg: coverageAvg,
			TopContributors: []Contributor{},
		}
		if key == analytics.NiacinKey {
			row.AssessedIntake, row.IntakeBasis = js.Some(assessed), js.Some(analytics.NiacinEquivalentsBasis)
		}
		if estimate.LowerBound {
			row.LowerBound = js.Some(true)
		}
		var assessment analytics.AdequacyAssessment
		if override, ok := goalOverride(key, in.Goals); ok {
			kind := analytics.TypeAI
			if key == "sodium" {
				kind = analytics.TypeCDRR
			}
			verdict := analytics.VerdictFor(assessed, analytics.NutrientReference{Target: override, Type: kind})
			pct := float64(float64(assessed/override) * 100)
			assessment = analytics.AdequacyAssessment{Verdict: verdict, Pct: pct, PctLow: pct, PctHigh: pct,
				Target: override, TargetLow: override, TargetHigh: override, Type: kind}
			row.ReferenceSource = "user_goal"
		} else {
			assessment = analytics.AssessAdequacy(rda.RDAEntry, assessed, in.Sex, &avgCalories)
			row.ReferenceSource = "iom"
			source := rda.Source
			row.ReferenceSet = &source
		}
		row.Target, row.TargetLow, row.TargetHigh = assessment.Target, assessment.TargetLow, assessment.TargetHigh
		row.ReferenceType = assessment.Type
		row.Pct, row.PctLow, row.PctHigh = assessment.Pct, assessment.PctLow, assessment.PctHigh
		row.Verdict = assessment.Verdict
		if estimate.LowerBound {
			row.Verdict = analytics.LowerBoundVerdict(assessment.Verdict, assessment.Type)
		}
		// A ceiling is missed by going over it, everything else by falling short.
		if assessment.Type == analytics.TypeCDRR {
			row.DeficitPerDay = max(0, assessed-assessment.Target)
		} else {
			row.DeficitPerDay = max(0, assessment.Target-assessed)
		}
		row.TopContributors = contributors(in.Entries, key, in.TopContributors)
		report.Nutrients = append(report.Nutrients, row)
	}

	slices.SortStableFunc(report.Nutrients, func(a, b GapRow) int {
		return cmp.Or(severity[a.Verdict]-severity[b.Verdict], cmp.Compare(a.Pct, b.Pct))
	})

	report.Summary.Unmeasured = len(report.Unmeasured)
	counts := map[string]*int{
		analytics.LikelyInadequate: &report.Summary.LikelyInadequate,
		analytics.Uncertain:        &report.Summary.Uncertain,
		analytics.AboveLimit:       &report.Summary.AboveLimit,
		analytics.NoConclusion:     &report.Summary.NoConclusion,
		analytics.DependsOnSex:     &report.Summary.DependsOnSex,
		analytics.LikelyAdequate:   &report.Summary.LikelyAdequate,
	}
	for _, row := range report.Nutrients {
		*counts[row.Verdict]++
	}
	return report
}
