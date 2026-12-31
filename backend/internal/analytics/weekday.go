package analytics

import (
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type DayTotals struct {
	Date     string
	Calories float64
	Protein  float64
	Carbs    float64
	Fat      float64
	Fiber    float64
}

type DayStats struct {
	AvgCalories float64 `json:"avgCalories"`
	AvgProtein  float64 `json:"avgProtein"`
	AvgCarbs    float64 `json:"avgCarbs"`
	AvgFat      float64 `json:"avgFat"`
	AvgFiber    float64 `json:"avgFiber"`
	Days        int     `json:"days"`
}

type WeekdayWeekendResult struct {
	Weekday         DayStats `json:"weekday"`
	Weekend         DayStats `json:"weekend"`
	CalorieDelta    float64  `json:"calorieDelta"`
	CalorieDeltaPct float64  `json:"calorieDeltaPct"`
	PValue          *float64 `json:"pValue"`
	Confidence      string   `json:"confidence"`
	SampleSize      int      `json:"sampleSize"`
}

func dayStats(days []DayTotals) DayStats {
	if len(days) == 0 {
		return DayStats{}
	}
	n := float64(len(days))
	return DayStats{
		total(days, func(d DayTotals) float64 { return d.Calories }) / n,
		total(days, func(d DayTotals) float64 { return d.Protein }) / n,
		total(days, func(d DayTotals) float64 { return d.Carbs }) / n,
		total(days, func(d DayTotals) float64 { return d.Fat }) / n,
		total(days, func(d DayTotals) float64 { return d.Fiber }) / n,
		len(days),
	}
}

// ComputeWeekdayWeekendSplit is computeWeekdayWeekendSplit.
func ComputeWeekdayWeekendSplit(days []DayTotals) WeekdayWeekendResult {
	var weekdays, weekends []DayTotals
	var weekdayCalories, weekendCalories []float64
	for _, d := range days {
		at, ok := js.ParseDate(d.Date + "T00:00:00")
		if ok && (at.Weekday() == time.Saturday || at.Weekday() == time.Sunday) {
			weekends, weekendCalories = append(weekends, d), append(weekendCalories, d.Calories)
		} else {
			weekdays, weekdayCalories = append(weekdays, d), append(weekdayCalories, d.Calories)
		}
	}
	result := WeekdayWeekendResult{Weekday: dayStats(weekdays), Weekend: dayStats(weekends), SampleSize: len(days)}
	result.CalorieDelta = result.Weekend.AvgCalories - result.Weekday.AvgCalories
	if result.Weekday.AvgCalories > 0 {
		result.CalorieDeltaPct = float64(float64(result.CalorieDelta/result.Weekday.AvgCalories) * 100)
	}
	if len(weekdays) >= 2 && len(weekends) >= 2 {
		result.PValue = number(WelchTTest(weekendCalories, weekdayCalories).PValue)
	}
	result.Confidence = Confidence(min(len(weekdays), len(weekends)))
	return result
}
