package analytics

import (
	"fmt"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const lateNightFrom = 21 * 60

// TimedEntry is an entry with its time of day; an empty EatenAt is none.
type TimedEntry struct {
	Date     string
	EatenAt  string
	Calories float64
}

type DailyEatingWindow struct {
	Date           string `json:"date"`
	FirstMealTime  string `json:"firstMealTime"`
	LastMealTime   string `json:"lastMealTime"`
	WindowMinutes  int    `json:"windowMinutes"`
	MealCount      int    `json:"mealCount"`
	LateNightMeals int    `json:"lateNightMeals"`
}

type MealTimingSummary struct {
	DailyWindows       []DailyEatingWindow `json:"dailyWindows"`
	AvgWindowMinutes   float64             `json:"avgWindowMinutes"`
	AvgFirstMealTime   string              `json:"avgFirstMealTime"`
	AvgLastMealTime    string              `json:"avgLastMealTime"`
	LateNightFrequency float64             `json:"lateNightFrequency"`
	HourlyDistribution []int               `json:"hourlyDistribution"`
}

func hhmm(minutes int) string { return fmt.Sprintf("%02d:%02d", minutes/60%24, minutes%60) }

// ExtractMealTimingPatterns is extractMealTimingPatterns.
func ExtractMealTimingPatterns(entries []TimedEntry, zone string) (MealTimingSummary, error) {
	summary := MealTimingSummary{
		DailyWindows: []DailyEatingWindow{}, AvgFirstMealTime: "00:00", AvgLastMealTime: "00:00",
		HourlyDistribution: make([]int, 24),
	}
	byDate := map[string][]int{}
	dates := []string{}
	for _, e := range entries {
		if e.EatenAt == "" {
			continue
		}
		point, ok, err := EatingDayOf(e.EatenAt, zone)
		if err != nil {
			return summary, err
		}
		if !ok {
			continue
		}
		summary.HourlyDistribution[point.ClockMinutes/60]++
		if _, seen := byDate[point.Date]; !seen {
			dates = append(dates, point.Date)
		}
		byDate[point.Date] = append(byDate[point.Date], point.Minutes)
	}
	var firsts, lasts []float64
	for _, date := range dates {
		minutes := byDate[date]
		first, last := slices.Min(minutes), slices.Max(minutes)
		late := 0
		for _, m := range minutes {
			if m >= lateNightFrom-eatingDayBoundary {
				late++
			}
		}
		firstClock, lastClock := (first+eatingDayBoundary)%minutesPerDay, (last+eatingDayBoundary)%minutesPerDay
		firsts = append(firsts, float64(firstClock))
		lasts = append(lasts, float64(lastClock))
		summary.DailyWindows = append(summary.DailyWindows,
			DailyEatingWindow{date, hhmm(firstClock), hhmm(lastClock), last - first, len(minutes), late})
	}
	slices.SortStableFunc(summary.DailyWindows, func(a, b DailyEatingWindow) int {
		return intl.LocaleCompare(a.Date, b.Date)
	})
	days := float64(len(summary.DailyWindows))
	if days == 0 {
		return summary, nil
	}
	summary.AvgWindowMinutes = total(summary.DailyWindows, func(d DailyEatingWindow) float64 {
		return float64(d.WindowMinutes)
	}) / days
	first, _ := CircularMeanMinutes(firsts)
	last, _ := CircularMeanMinutes(lasts)
	summary.AvgFirstMealTime = hhmm(int(js.Round(first)) % minutesPerDay)
	summary.AvgLastMealTime = hhmm(int(js.Round(last)) % minutesPerDay)
	lateDays := 0.0
	for _, d := range summary.DailyWindows {
		if d.LateNightMeals > 0 {
			lateDays++
		}
	}
	summary.LateNightFrequency = float64(float64(lateDays/days) * 100)
	return summary, nil
}
