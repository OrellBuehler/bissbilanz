package analytics

import "math"

type FrontLoadingResult struct {
	AvgMorningPct  float64 `json:"avgMorningPct"`
	DaysAbove50Pct int     `json:"daysAbove50Pct"`
	TotalDays      int     `json:"totalDays"`
	Confidence     string  `json:"confidence"`
	SampleSize     int     `json:"sampleSize"`
}

// ComputeCalorieFrontLoading is computeCalorieFrontLoading with its cutoffHour,
// 14 unless said otherwise.
func ComputeCalorieFrontLoading(entries []TimedEntry, zone string, cutoffHour int) (FrontLoadingResult, error) {
	type day struct{ morning, total float64 }
	byDate := map[string]*day{}
	var days []*day
	cutoff := cutoffHour*60 - eatingDayBoundary
	for _, e := range entries {
		if e.EatenAt == "" {
			continue
		}
		point, ok, err := EatingDayOf(e.EatenAt, zone)
		if err != nil {
			return FrontLoadingResult{}, err
		}
		if !ok {
			continue
		}
		d := byDate[point.Date]
		if d == nil {
			d = &day{}
			byDate[point.Date] = d
			days = append(days, d)
		}
		d.total += e.Calories
		if point.Minutes < cutoff {
			d.morning += e.Calories
		}
	}
	n := len(days)
	if n == 0 {
		return FrontLoadingResult{Confidence: Insufficient}, nil
	}
	sum, above := 0.0, 0
	for _, d := range days {
		pct := 0.0
		if d.total > 0 {
			pct = float64(float64(d.morning/d.total) * 100)
		}
		sum += pct
		if pct > 50 {
			above++
		}
	}
	return FrontLoadingResult{sum / float64(n), above, n, Confidence(n), n}, nil
}

type CalorieCyclingResult struct {
	Mean       float64 `json:"mean"`
	Stddev     float64 `json:"stddev"`
	CV         float64 `json:"cv"`
	Pattern    string  `json:"pattern"`
	HighDays   int     `json:"highDays"`
	LowDays    int     `json:"lowDays"`
	Confidence string  `json:"confidence"`
	SampleSize int     `json:"sampleSize"`
}

// ComputeCalorieCycling is computeCalorieCycling over the calories of each day.
func ComputeCalorieCycling(calories []float64) CalorieCyclingResult {
	n := len(calories)
	if n == 0 {
		return CalorieCyclingResult{Pattern: "consistent", Confidence: Insufficient}
	}
	average := mean(calories)
	stddev := math.Sqrt(deviation(calories, average, float64(n)))
	cv := 0.0
	if average > 0 {
		cv = float64(float64(stddev/average) * 100)
	}
	pattern := "high_variance"
	switch {
	case cv < 15:
		pattern = "consistent"
	case cv < 30:
		pattern = "moderate"
	}
	high, low := 0, 0
	for _, c := range calories {
		if c > float64(average+stddev) {
			high++
		}
		if c < float64(average-stddev) {
			low++
		}
	}
	return CalorieCyclingResult{average, stddev, cv, pattern, high, low, Confidence(n), n}
}
