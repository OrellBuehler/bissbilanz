package analytics

import (
	"cmp"
	"math"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type ProteinEntry struct {
	Date     string
	MealType string
	Protein  float64
}

type ProteinDistributionResult struct {
	Score               float64 `json:"score"`
	AvgPerMeal          float64 `json:"avgPerMeal"`
	MealsPerDay         float64 `json:"mealsPerDay"`
	MealsBelowThreshold int     `json:"mealsBelowThreshold"`
	TotalMeals          int     `json:"totalMeals"`
	Threshold           float64 `json:"threshold"`
	Confidence          string  `json:"confidence"`
	SampleSize          int     `json:"sampleSize"`
}

// ProteinPerMealThreshold is proteinPerMealThreshold, nil for an unknown weight.
func ProteinPerMealThreshold(bodyWeightKg *float64) float64 {
	if bodyWeightKg == nil || *bodyWeightKg <= 0 {
		return ProteinDefaultPerMealG
	}
	return max(ProteinDefaultPerMealG, float64(ProteinPerMealGPerKg**bodyWeightKg))
}

// ComputeProteinDistribution is computeProteinDistribution.
func ComputeProteinDistribution(entries []ProteinEntry, threshold float64) ProteinDistributionResult {
	sums := map[string]float64{}
	keys := []string{}
	for _, e := range entries {
		key := e.Date + "__" + e.MealType
		if _, seen := sums[key]; !seen {
			keys = append(keys, key)
		}
		sums[key] += e.Protein
	}
	byDate := map[string][]float64{}
	days := []string{}
	for _, key := range keys {
		date, _, _ := strings.Cut(key, "__")
		if _, seen := byDate[date]; !seen {
			days = append(days, date)
		}
		byDate[date] = append(byDate[date], sums[key])
	}
	n := len(days)
	if n == 0 {
		return ProteinDistributionResult{Threshold: threshold, Confidence: Insufficient}
	}
	var variations []float64
	protein, meals, below := 0.0, 0, 0
	for _, date := range days {
		day := byDate[date]
		protein += total(day, func(v float64) float64 { return v })
		meals += len(day)
		for _, p := range day {
			if p < threshold {
				below++
			}
		}
		padded := slices.Clone(day)
		for len(padded) < ProteinTargetFeedingsPerDay {
			padded = append(padded, 0)
		}
		if m := mean(padded); m > 0 {
			variations = append(variations, math.Sqrt(deviation(padded, m, float64(len(padded))))/m)
		} else {
			variations = append(variations, 0)
		}
	}
	perMeal := 0.0
	if meals > 0 {
		perMeal = protein / float64(meals)
	}
	return ProteinDistributionResult{
		max(0, 100-float64(mean(variations)*100)), perMeal, float64(meals) / float64(n),
		below, meals, threshold, Confidence(n), n,
	}
}

type LowestProteinMeal struct {
	MealType   string  `json:"mealType"`
	AvgProtein float64 `json:"avgProtein"`
}

type ProteinPerDayResult struct {
	AvgPerDay  float64            `json:"avgPerDay"`
	PerKg      *float64           `json:"perKg"`
	LowestMeal *LowestProteinMeal `json:"lowestMeal"`
	Confidence string             `json:"confidence"`
	SampleSize int                `json:"sampleSize"`
}

// ComputeProteinPerDay is computeProteinPerDay.
func ComputeProteinPerDay(entries []ProteinEntry, bodyWeightKg *float64, mealOrder []string) ProteinPerDayResult {
	type meal struct {
		protein float64
		dates   map[string]bool
	}
	dates := map[string]bool{}
	meals := map[string]*meal{}
	order := []string{}
	sum := 0.0
	for _, e := range entries {
		dates[e.Date] = true
		sum += e.Protein
		m := meals[e.MealType]
		if m == nil {
			m = &meal{dates: map[string]bool{}}
			meals[e.MealType] = m
			order = append(order, e.MealType)
		}
		m.protein += e.Protein
		m.dates[e.Date] = true
	}
	n := len(dates)
	result := ProteinPerDayResult{Confidence: Confidence(n), SampleSize: n}
	if n > 0 {
		result.AvgPerDay = sum / float64(n)
		if bodyWeightKg != nil && *bodyWeightKg > 0 {
			result.PerKg = number(result.AvgPerDay / *bodyWeightKg)
		}
	}
	position := func(mealType string) int {
		if i := slices.Index(mealOrder, mealType); i >= 0 {
			return i
		}
		return len(mealOrder)
	}
	var usual []LowestProteinMeal
	for _, mealType := range order {
		if m := meals[mealType]; mealType != "Snacks" && len(m.dates)*2 >= n {
			usual = append(usual, LowestProteinMeal{mealType, m.protein / float64(len(m.dates))})
		}
	}
	slices.SortStableFunc(usual, func(a, b LowestProteinMeal) int {
		if d := a.AvgProtein - b.AvgProtein; d < 0 {
			return -1
		} else if d > 0 {
			return 1
		}
		return cmp.Or(position(a.MealType)-position(b.MealType), js.Compare(a.MealType, b.MealType))
	})
	if len(usual) >= 2 {
		result.LowestMeal = &usual[0]
	}
	return result
}
