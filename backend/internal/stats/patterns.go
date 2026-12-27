package stats

import (
	"fmt"
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The habit picture put together from the analytics functions.

type PatternEntry struct {
	Date     string `json:"date"`
	MealType string `json:"mealType"`
	// EatenAt is empty when unknown.
	EatenAt  string  `json:"eatenAt"`
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	FoodID   *string `json:"foodId"`
	RecipeID *string `json:"recipeId"`
	FoodName string  `json:"foodName"`
	// Supplement leaves the entry out of everything about meals and foods.
	Supplement bool `json:"supplement"`
}

type MealSlot struct {
	MealType    string  `json:"mealType"`
	DaysLogged  int     `json:"daysLogged"`
	SharePct    float64 `json:"sharePct"`
	AvgCalories float64 `json:"avgCalories"`
	AvgProtein  float64 `json:"avgProtein"`
	// AvgTime is the circular mean of the local clock time, nil when nothing
	// carried a time.
	AvgTime *string `json:"avgTimeHHmm"`
}

// SummarizeMealSlots is summarizeMealSlots.
func SummarizeMealSlots(entries []PatternEntry, zone string) ([]MealSlot, error) {
	type slot struct {
		calories, protein float64
		dates             map[string]bool
		minutes           []float64
	}
	slots := map[string]*slot{}
	order := []string{}
	total := 0.0
	for _, e := range entries {
		meal := e.MealType
		if meal == "" {
			meal = "Unknown"
		}
		s := slots[meal]
		if s == nil {
			s = &slot{dates: map[string]bool{}}
			slots[meal] = s
			order = append(order, meal)
		}
		s.calories += e.Calories
		s.protein += e.Protein
		s.dates[e.Date] = true
		total += e.Calories
		if e.EatenAt != "" {
			minutes, ok, err := analytics.LocalMinutesOfDay(e.EatenAt, zone)
			if err != nil {
				return nil, err
			}
			if ok {
				s.minutes = append(s.minutes, float64(minutes))
			}
		}
	}
	out := make([]MealSlot, len(order))
	for i, meal := range order {
		s := slots[meal]
		days := len(s.dates)
		out[i] = MealSlot{MealType: meal, DaysLogged: days}
		if total > 0 {
			out[i].SharePct = float64(float64(s.calories/total) * 100)
		}
		if days > 0 {
			out[i].AvgCalories, out[i].AvgProtein = s.calories/float64(days), s.protein/float64(days)
		}
		if m, ok := analytics.CircularMeanMinutes(s.minutes); ok {
			at := fmt.Sprintf("%02d:%02d", int(math.Floor(m/60))%24, int(js.Round(m))%60)
			out[i].AvgTime = &at
		}
	}
	slices.SortStableFunc(out, func(a, b MealSlot) int { return sign(b.SharePct - a.SharePct) })
	return out, nil
}

// MealTimingPattern is the meal timing without its per day windows, which would
// only make the answer large.
type MealTimingPattern struct {
	AvgWindowMinutes   float64 `json:"avgWindowMinutes"`
	AvgFirstMealTime   string  `json:"avgFirstMealTime"`
	AvgLastMealTime    string  `json:"avgLastMealTime"`
	LateNightFrequency float64 `json:"lateNightFrequency"`
	HourlyDistribution []int   `json:"hourlyDistribution"`
}

type EatingPatterns struct {
	TimeZone            string                              `json:"timeZone"`
	MealTiming          MealTimingPattern                   `json:"mealTiming"`
	MealRegularity      analytics.MealRegularityResult      `json:"mealRegularity"`
	CalorieFrontLoading analytics.FrontLoadingResult        `json:"calorieFrontLoading"`
	CalorieCycling      analytics.CalorieCyclingResult      `json:"calorieCycling"`
	WeekdayWeekend      analytics.WeekdayWeekendResult      `json:"weekdayWeekend"`
	ProteinPerDay       analytics.ProteinPerDayResult       `json:"proteinPerDay"`
	ProteinDistribution analytics.ProteinDistributionResult `json:"proteinDistribution"`
	ProteinThresholdG   float64                             `json:"proteinThresholdG"`
	MealSlots           []MealSlot                          `json:"mealSlots"`
	FoodDiversity       analytics.FoodDiversityResult       `json:"foodDiversity"`
}

type PatternInput struct {
	Entries      []PatternEntry        `json:"entries"`
	Days         []analytics.DayTotals `json:"days"`
	TimeZone     string                `json:"timeZone"`
	BodyWeightKg *float64              `json:"bodyWeightKg"`
	// MaxDiversityWeeks is 8 when nil.
	MaxDiversityWeeks *int `json:"maxDiversityWeeks"`
}

const frontLoadingCutoffHour = 14

// BuildEatingPatterns is buildEatingPatterns. It fails for a zone nobody knows
// and for a day of an entry that cannot be read.
func BuildEatingPatterns(in PatternInput) (*EatingPatterns, error) {
	weeks := 8
	if in.MaxDiversityWeeks != nil {
		weeks = *in.MaxDiversityWeeks
	}
	var eaten []PatternEntry
	var timed, allTimed []analytics.TimedEntry
	var mealTimes []analytics.MealTime
	var diverse []analytics.FoodEntry
	var proteins []analytics.ProteinEntry
	for _, e := range in.Entries {
		at := analytics.TimedEntry{Date: e.Date, EatenAt: e.EatenAt, Calories: e.Calories}
		allTimed = append(allTimed, at)
		proteins = append(proteins, analytics.ProteinEntry{Date: e.Date, MealType: e.MealType, Protein: e.Protein})
		if e.Supplement {
			continue
		}
		eaten = append(eaten, e)
		timed = append(timed, at)
		mealTimes = append(mealTimes, analytics.MealTime{Date: e.Date, MealType: e.MealType, EatenAt: e.EatenAt})
		diverse = append(diverse, analytics.FoodEntry{Date: e.Date, FoodID: e.FoodID, RecipeID: e.RecipeID, FoodName: e.FoodName})
	}
	timing, err := analytics.ExtractMealTimingPatterns(timed, in.TimeZone)
	if err != nil {
		return nil, err
	}
	diversity := analytics.ComputeFoodDiversity(diverse)
	threshold := analytics.ProteinPerMealThreshold(in.BodyWeightKg)
	regularity, err := analytics.ComputeMealRegularity(mealTimes, in.TimeZone)
	if err != nil {
		return nil, err
	}
	frontLoading, err := analytics.ComputeCalorieFrontLoading(allTimed, in.TimeZone, frontLoadingCutoffHour)
	if err != nil {
		return nil, err
	}
	calories := make([]float64, len(in.Days))
	for i, d := range in.Days {
		calories[i] = d.Calories
	}
	slots, err := SummarizeMealSlots(eaten, in.TimeZone)
	if err != nil {
		return nil, err
	}
	// slice(-n): the last n, all of them for 0.
	if n := len(diversity.WeeklyData); weeks > 0 {
		diversity.WeeklyData = diversity.WeeklyData[max(0, n-weeks):]
	} else {
		diversity.WeeklyData = diversity.WeeklyData[min(n, -weeks):]
	}
	return &EatingPatterns{
		TimeZone: in.TimeZone,
		MealTiming: MealTimingPattern{timing.AvgWindowMinutes, timing.AvgFirstMealTime, timing.AvgLastMealTime,
			timing.LateNightFrequency, timing.HourlyDistribution},
		MealRegularity:      regularity,
		CalorieFrontLoading: frontLoading,
		CalorieCycling:      analytics.ComputeCalorieCycling(calories),
		WeekdayWeekend:      analytics.ComputeWeekdayWeekendSplit(in.Days),
		ProteinPerDay:       analytics.ComputeProteinPerDay(proteins, in.BodyWeightKg, nil),
		ProteinDistribution: analytics.ComputeProteinDistribution(proteins, threshold),
		ProteinThresholdG:   threshold,
		MealSlots:           slots,
		FoodDiversity:       diversity,
	}, nil
}
