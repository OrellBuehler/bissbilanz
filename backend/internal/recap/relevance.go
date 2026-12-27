// Package recap is $lib/recap: the year in review.
package recap

import "math"

const (
	MinLoggedDays  = 60
	MinEarlierDays = 30
	minActiveWeeks = 8
	minWeekShare   = 0.25
)

var habits = map[string]int{"water": 40, "sleep": 40, "supplements": 30, "fasting": 15, "weight": 12}

func weekOf(day int) int { return int(math.Floor(float64(day) / 7)) }

// ActiveWeeks is activeWeeks.
func ActiveWeeks(days []int) int {
	weeks := map[int]bool{}
	for _, day := range days {
		weeks[weekOf(day)] = true
	}
	return len(weeks)
}

// IsHabit is isHabit for "water", "sleep", "supplements", "fasting" or "weight".
func IsHabit(habit string, days []int, diaryWeeks int) bool {
	distinct := map[int]bool{}
	for _, day := range days {
		distinct[day] = true
	}
	return len(distinct) >= habits[habit] &&
		ActiveWeeks(days) >= max(minActiveWeeks, int(math.Ceil(float64(diaryWeeks)*minWeekShare)))
}
