package analytics

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
)

// FoodEntry names what was eaten: the food, else the recipe, else the name.
type FoodEntry struct {
	Date     string
	FoodID   *string
	RecipeID *string
	FoodName string
}

type WeekDiversity struct {
	WeekStart   string `json:"weekStart"`
	UniqueCount int    `json:"uniqueCount"`
}

type FoodDiversityResult struct {
	AvgUniqueFoodsPerWeek float64         `json:"avgUniqueFoodsPerWeek"`
	CurrentWeekUnique     int             `json:"currentWeekUnique"`
	Trend                 string          `json:"trend"`
	WeeklyData            []WeekDiversity `json:"weeklyData"`
	Confidence            string          `json:"confidence"`
	SampleSize            int             `json:"sampleSize"`
}

// ComputeFoodDiversity is computeFoodDiversity; weeks start on Monday.
func ComputeFoodDiversity(entries []FoodEntry) FoodDiversityResult {
	byWeek := map[string]map[string]bool{}
	weekly := []WeekDiversity{}
	for _, e := range entries {
		start := dates.Shift(e.Date, -((dates.Weekday(e.Date) + 6) % 7))
		if byWeek[start] == nil {
			byWeek[start] = map[string]bool{}
			weekly = append(weekly, WeekDiversity{WeekStart: start})
		}
		id := e.FoodName
		if e.FoodID != nil {
			id = *e.FoodID
		} else if e.RecipeID != nil {
			id = *e.RecipeID
		}
		byWeek[start][id] = true
	}
	for i := range weekly {
		weekly[i].UniqueCount = len(byWeek[weekly[i].WeekStart])
	}
	slices.SortStableFunc(weekly, func(a, b WeekDiversity) int { return intl.LocaleCompare(a.WeekStart, b.WeekStart) })
	weeks := len(weekly)
	if weeks == 0 {
		return FoodDiversityResult{Trend: "stable", WeeklyData: weekly, Confidence: Insufficient}
	}
	average := func(w []WeekDiversity) float64 {
		return total(w, func(w WeekDiversity) float64 { return float64(w.UniqueCount) }) / float64(len(w))
	}
	trend := "stable"
	if weeks >= 4 {
		recent, previous := average(weekly[weeks-2:]), average(weekly[weeks-4:weeks-2])
		if previous > 0 {
			switch change := float64(float64(float64(recent-previous)/previous) * 100); {
			case change > 10:
				trend = "increasing"
			case change < -10:
				trend = "decreasing"
			}
		}
	}
	return FoodDiversityResult{average(weekly), weekly[weeks-1].UniqueCount, trend, weekly, Confidence(weeks), len(entries)}
}
