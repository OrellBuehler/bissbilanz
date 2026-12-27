package mealplan

import (
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func round(value float64, decimals int) float64 {
	scale := math.Pow10(decimals)
	return js.Round(float64(value*scale)) / scale
}

// WeekStart is the Monday of the week a day is in.
func WeekStart(date string) string {
	return dates.Shift(date, -((dates.Weekday(date) + 6) % 7))
}

// ISOWeek is the ISO 8601 week number.
func ISOWeek(date string) int {
	thursday := dates.Shift(WeekStart(date), 3)
	return dates.Between(thursday[:4]+"-01-01", thursday)/7 + 1
}

type PlanNutrition struct {
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
	Fiber    float64 `json:"fiber"`
}

func orZero(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}

func (n *PlanNutrition) add(o PlanNutrition) {
	n.Calories += o.Calories
	n.Protein += o.Protein
	n.Carbs += o.Carbs
	n.Fat += o.Fat
	n.Fiber += o.Fiber
}

func nutritionOf(meals []PlannedMeal) PlanNutrition {
	var sum PlanNutrition
	for _, m := range meals {
		sum.add(PlanNutrition{
			float64(orZero(m.Calories) * m.Servings), float64(orZero(m.Protein) * m.Servings),
			float64(orZero(m.Carbs) * m.Servings), float64(orZero(m.Fat) * m.Servings),
			float64(orZero(m.Fiber) * m.Servings),
		})
	}
	return sum
}

func rounded(v PlanNutrition) PlanNutrition {
	return PlanNutrition{round(v.Calories, 0), round(v.Protein, 1), round(v.Carbs, 1), round(v.Fat, 1), round(v.Fiber, 1)}
}

type PlanDay struct {
	Date  string `json:"date"`
	Meals int    `json:"meals"`
	PlanNutrition
}

type PlanWeek struct {
	Start       string         `json:"start"`
	End         string         `json:"end"`
	ISOWeek     int            `json:"isoWeek"`
	Days        []PlanDay      `json:"days"`
	PlannedDays int            `json:"plannedDays"`
	Average     *PlanNutrition `json:"average"`
}

// Week is planWeek, the week of date.
func Week(meals []PlannedMeal, date string) PlanWeek {
	start := WeekStart(date)
	week := PlanWeek{Start: start, End: dates.Shift(start, 6), ISOWeek: ISOWeek(start)}
	var sum PlanNutrition
	for offset := range 7 {
		day := dates.Shift(start, offset)
		var ofDay []PlannedMeal
		for _, m := range meals {
			if m.Date == day {
				ofDay = append(ofDay, m)
			}
		}
		nutrition := nutritionOf(ofDay)
		if slices.ContainsFunc(ofDay, func(m PlannedMeal) bool { return m.Calories != nil }) {
			week.PlannedDays++
			sum.add(nutrition)
		}
		week.Days = append(week.Days, PlanDay{day, len(ofDay), rounded(nutrition)})
	}
	if n := float64(week.PlannedDays); n > 0 {
		average := rounded(PlanNutrition{sum.Calories / n, sum.Protein / n, sum.Carbs / n, sum.Fat / n, sum.Fiber / n})
		week.Average = &average
	}
	return week
}

// eats reports whether meal is cook or eats its leftovers.
func eats(meal, cook PlannedMeal) bool {
	return meal.ID == cook.ID || (meal.LeftoverOfID != nil && *meal.LeftoverOfID == cook.ID)
}

// EatenServings is eatenServings.
func EatenServings(meals []PlannedMeal, cook PlannedMeal) float64 {
	sum := 0.0
	for _, m := range meals {
		if eats(m, cook) {
			sum += float64(m.Servings * m.People)
		}
	}
	return sum
}

// LeftoverRest is leftoverRest.
func LeftoverRest(meals []PlannedMeal, cook PlannedMeal) float64 {
	if cook.LeftoverOfID != nil || cook.CookedServings == nil {
		return 0
	}
	return max(0, round(*cook.CookedServings-EatenServings(meals, cook), 2))
}
