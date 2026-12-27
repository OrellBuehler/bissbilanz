// Package meals is src/lib/utils/meals.ts.
package meals

import (
	"math"
	"slices"
	"sort"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var DefaultMealTypes = []string{"Breakfast", "Lunch", "Dinner", "Snacks"}

var aliases = map[string]string{
	"breakfast": "Breakfast",
	"lunch":     "Lunch",
	"dinner":    "Dinner",
	"snack":     "Snacks",
	"snacks":    "Snacks",
}

func Normalize(value string) string {
	if v, ok := aliases[js.ToLower(value)]; ok {
		return v
	}
	return value
}

func Merge(defaults, custom []string) []string {
	return append(append([]string{}, defaults...), custom...)
}

// Order is orderMealTypes: the defaults, then custom meals in order of
// appearance, then the user's mealOrder applied on top.
func Order(entryMealTypes, mealOrder []string) []string {
	all := append([]string{}, DefaultMealTypes...)
	for _, m := range entryMealTypes {
		if !slices.Contains(all, m) {
			all = append(all, m)
		}
	}
	if len(mealOrder) == 0 {
		return all
	}
	index := make(map[string]int, len(mealOrder))
	for i, name := range mealOrder {
		index[name] = i
	}
	at := func(name string) int {
		if i, ok := index[name]; ok {
			return i
		}
		return math.MaxInt
	}
	sort.SliceStable(all, func(a, b int) bool { return at(all[a]) < at(all[b]) })
	return all
}

type TimeframeInput struct {
	MealType  string
	StartTime string
	EndTime   string
}

type Timeframe struct {
	MealType    string
	StartMinute int
	EndMinute   int
}

const (
	InvalidTime     = "invalid-time"
	InvalidRange    = "invalid-range"
	Overlap         = "overlap"
	MissingMealType = "missing-meal-type"
)

func ParseTimeToMinutes(value string) (int, bool) {
	if len(value) != 5 || value[2] != ':' {
		return 0, false
	}
	for _, i := range []int{0, 1, 3, 4} {
		if value[i] < '0' || value[i] > '9' {
			return 0, false
		}
	}
	hour := int(value[0]-'0')*10 + int(value[1]-'0')
	minute := int(value[3]-'0')*10 + int(value[4]-'0')
	if hour > 23 || minute > 59 {
		return 0, false
	}
	return hour*60 + minute, true
}

func ResolveForMinute(minuteOfDay int, timeframes []Timeframe) (string, bool) {
	for _, t := range timeframes {
		if minuteOfDay >= t.StartMinute && minuteOfDay < t.EndMinute {
			return t.MealType, true
		}
	}
	return "", false
}

// ValidateTimeframes returns the windows sorted by start, or the error code.
func ValidateTimeframes(inputs []TimeframeInput) ([]Timeframe, string) {
	normalized := make([]Timeframe, 0, len(inputs))
	for _, input := range inputs {
		mealType := js.Trim(input.MealType)
		if mealType == "" {
			return nil, MissingMealType
		}
		start, okStart := ParseTimeToMinutes(input.StartTime)
		end, okEnd := ParseTimeToMinutes(input.EndTime)
		if !okStart || !okEnd {
			return nil, InvalidTime
		}
		if start >= end {
			return nil, InvalidRange
		}
		normalized = append(normalized, Timeframe{mealType, start, end})
	}
	sort.SliceStable(normalized, func(a, b int) bool {
		return normalized[a].StartMinute < normalized[b].StartMinute
	})
	for i := 1; i < len(normalized); i++ {
		if normalized[i].StartMinute < normalized[i-1].EndMinute {
			return nil, Overlap
		}
	}
	return normalized, ""
}

// ByTime is getCurrentMealByTime for the given local time (UTC on the server).
func ByTime(now time.Time) string {
	switch hour := now.Hour(); {
	case hour < 11:
		return "Breakfast"
	case hour < 15:
		return "Lunch"
	case hour < 18:
		return "Snacks"
	}
	return "Dinner"
}
