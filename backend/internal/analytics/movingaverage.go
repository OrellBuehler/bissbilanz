// Package analytics is $lib/analytics: pure calculations over the diary.
package analytics

import (
	"math"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type WeightInput struct {
	Date     string
	WeightKg float64
	LoggedAt *string
}

type WeightPoint struct {
	Date      string  `json:"date"`
	WeightKg  float64 `json:"weightKg"`
	MovingAvg float64 `json:"movingAvg"`
}

// EpochDay is Math.floor(Date.parse(date) / 86400000), NaN for an unreadable date.
func EpochDay(date string) float64 {
	at, ok := js.ParseDate(date)
	if !ok {
		return math.NaN()
	}
	return math.Floor(js.Millis(at) / 86_400_000)
}

// WeightMovingAverage collapses a day to its latest measurement and averages the
// windowDays calendar days ending on each day.
func WeightMovingAverage(entries []WeightInput, windowDays int) []WeightPoint {
	text := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	at := map[string]int{}
	var daily []WeightInput
	for _, e := range entries {
		if math.IsNaN(EpochDay(e.Date)) {
			continue
		}
		i, seen := at[e.Date]
		if !seen {
			at[e.Date] = len(daily)
			daily = append(daily, e)
		} else if js.Compare(text(e.LoggedAt), text(daily[i].LoggedAt)) >= 0 {
			daily[i] = e
		}
	}
	slices.SortStableFunc(daily, func(a, b WeightInput) int { return strings.Compare(a.Date, b.Date) })
	out := make([]WeightPoint, len(daily))
	for i, e := range daily {
		start := EpochDay(e.Date) - float64(windowDays-1)
		sum, count := 0.0, 0.0
		for j := i; j >= 0 && EpochDay(daily[j].Date) >= start; j-- {
			sum += daily[j].WeightKg
			count++
		}
		out[i] = WeightPoint{e.Date, e.WeightKg, sum / count}
	}
	return out
}
