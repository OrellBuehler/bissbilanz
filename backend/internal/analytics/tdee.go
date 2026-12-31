package analytics

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const (
	minMaintenanceKcal = 1200
	maxMaintenanceKcal = 5000
)

// DayPoint is a value on a calendar day counted from the epoch.
type DayPoint struct {
	Date  string  `json:"date"`
	Day   float64 `json:"day"`
	Value float64 `json:"value"`
}

// DatedWeight is a weighing; a nil WeightKg is a day without one.
type DatedWeight struct {
	Date     string
	WeightKg *float64
}

// MeasuredWeights is measuredWeights: one weight per measured date.
func MeasuredWeights(series []DatedWeight) []DayPoint {
	var measured []WeightInput
	for _, e := range series {
		if e.WeightKg != nil {
			measured = append(measured, WeightInput{Date: e.Date, WeightKg: *e.WeightKg})
		}
	}
	out := []DayPoint{}
	for _, p := range WeightMovingAverage(measured, 1) {
		out = append(out, DayPoint{p.Date, EpochDay(p.Date + "T00:00:00Z"), p.WeightKg})
	}
	return out
}

func meansOf(points []DayPoint) (x, y float64) {
	n := float64(len(points))
	return total(points, func(p DayPoint) float64 { return p.Day }) / n,
		total(points, func(p DayPoint) float64 { return p.Value }) / n
}

// slopePerDay is the least squares slope of the value on the day.
func slopePerDay(points []DayPoint) float64 {
	xMean, yMean := meansOf(points)
	num, den := 0.0, 0.0
	for _, p := range points {
		dx := float64(p.Day - xMean)
		num += float64(dx * float64(p.Value-yMean))
		den += float64(dx * dx)
	}
	if den == 0 {
		return 0
	}
	return num / den
}

type CalorieRange struct {
	Low  float64 `json:"low"`
	High float64 `json:"high"`
}

// RangeOfCalories is calorieRange, the 95% range of a maintenance estimate.
func RangeOfCalories(estimate float64, points []DayPoint, kcalPerKg float64) (CalorieRange, bool) {
	n := len(points)
	if n < 3 || estimate < minMaintenanceKcal || estimate > maxMaintenanceKcal {
		return CalorieRange{}, false
	}
	slope := slopePerDay(points)
	xMean, yMean := meansOf(points)
	ssr, sxx := 0.0, 0.0
	for _, p := range points {
		dx := float64(p.Day - xMean)
		residual := float64(float64(p.Value-yMean) - float64(slope*dx))
		ssr += float64(residual * residual)
		sxx += float64(dx * dx)
	}
	se := math.Sqrt(ssr / float64(n-2) / sxx)
	halfWidth := max(TDEERangeMinHalfWidthKcal, float64(float64(StudentT95(float64(n-2))*se)*kcalPerKg))
	round := func(kcal float64) float64 {
		return float64(js.Round(kcal/TDEERangeRoundKcal) * TDEERangeRoundKcal)
	}
	return CalorieRange{
		round(max(minMaintenanceKcal, float64(estimate-halfWidth))),
		round(min(maxMaintenanceKcal, float64(estimate+halfWidth))),
	}, true
}
