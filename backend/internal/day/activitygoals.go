// Package day holds the rules of a single day: the activity-adjusted goals,
// fasting, the headline of Today and the order of its sections.
package day

import "github.com/OrellBuehler/bissbilanz/backend/internal/js"

type ActivityAdjustment struct {
	Enabled       bool    `json:"enabled"`
	CreditPercent float64 `json:"creditPercent"`
}

// AdjustGoalsForActivity returns a copy of the goals with activityBonus added,
// the five macro goals raised by it. Nil goals stay nil.
func AdjustGoalsForActivity(goals *js.Object, activityCalories *float64, o ActivityAdjustment) *js.Object {
	if goals == nil {
		return nil
	}
	var calories float64
	if activityCalories != nil {
		calories = *activityCalories
	}
	number := func(key string) float64 {
		v, _ := goals.Get(key).(float64)
		return v
	}
	goal := number("calorieGoal")
	var bonus float64
	if o.Enabled && calories > 0 && goal > 0 {
		bonus = js.Round(calories * o.CreditPercent / 100)
	}
	out := goals.Clone()
	if bonus <= 0 {
		return out.Set("activityBonus", 0.0)
	}
	factor := (goal + bonus) / goal
	out.Set("calorieGoal", goal+bonus)
	for _, key := range []string{"proteinGoal", "carbGoal", "fatGoal", "fiberGoal"} {
		out.Set(key, js.Round(number(key)*factor))
	}
	return out.Set("activityBonus", bonus)
}

// ActivityAdjustmentOptions reads the two preferences, nil while they are unknown.
func ActivityAdjustmentOptions(enabled *bool, creditPercent *float64) ActivityAdjustment {
	o := ActivityAdjustment{CreditPercent: 100}
	if enabled != nil {
		o.Enabled = *enabled
	}
	if creditPercent != nil {
		o.CreditPercent = *creditPercent
	}
	return o
}

// AdjustCalorieGoalForActivity is nil without a calorie goal.
func AdjustCalorieGoalForActivity(calorieGoal, activityCalories *float64, o ActivityAdjustment) *float64 {
	if calorieGoal == nil {
		return nil
	}
	goals := js.NewObject("calorieGoal", *calorieGoal, "proteinGoal", 0.0, "carbGoal", 0.0, "fatGoal", 0.0, "fiberGoal", 0.0)
	v := AdjustGoalsForActivity(goals, activityCalories, o).Get("calorieGoal").(float64)
	return &v
}
