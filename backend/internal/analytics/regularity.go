package analytics

// MealTime is one entry of computeMealRegularity; an empty EatenAt is none.
type MealTime struct {
	Date     string
	MealType string
	EatenAt  string
}

type MealRegularity struct {
	MealType      string  `json:"mealType"`
	AvgMinute     float64 `json:"avgMinute"`
	StddevMinutes float64 `json:"stddevMinutes"`
	Regularity    string  `json:"regularity"`
}

type MealRegularityResult struct {
	Meals        []MealRegularity `json:"meals"`
	OverallScore float64          `json:"overallScore"`
	Confidence   string           `json:"confidence"`
	SampleSize   int              `json:"sampleSize"`
}

// ComputeMealRegularity is computeMealRegularity.
func ComputeMealRegularity(entries []MealTime, zone string) (MealRegularityResult, error) {
	type meal struct {
		dates   []string
		minutes map[string]int
	}
	byMeal := map[string]*meal{}
	order := []string{}
	for _, e := range entries {
		if e.EatenAt == "" {
			continue
		}
		minutes, ok, err := LocalMinutesOfDay(e.EatenAt, zone)
		if err != nil {
			return MealRegularityResult{}, err
		}
		if !ok {
			continue
		}
		m := byMeal[e.MealType]
		if m == nil {
			m = &meal{minutes: map[string]int{}}
			byMeal[e.MealType] = m
			order = append(order, e.MealType)
		}
		existing, seen := m.minutes[e.Date]
		if !seen {
			m.dates = append(m.dates, e.Date)
		}
		if !seen || minutes < existing {
			m.minutes[e.Date] = minutes
		}
	}
	dates := map[string]bool{}
	for _, e := range entries {
		if e.EatenAt != "" {
			dates[e.Date] = true
		}
	}
	result := MealRegularityResult{Meals: []MealRegularity{}, Confidence: Insufficient}
	if len(byMeal) == 0 {
		return result, nil
	}
	var stddevs []float64
	for _, mealType := range order {
		m := byMeal[mealType]
		minutes := make([]float64, len(m.dates))
		for i, date := range m.dates {
			minutes[i] = float64(m.minutes[date])
		}
		average, _ := CircularMeanMinutes(minutes)
		stddev := CircularStdMinutes(minutes)
		regularity := Low
		switch {
		case stddev < 30:
			regularity = High
		case stddev < 60:
			regularity = Medium
		}
		result.Meals = append(result.Meals, MealRegularity{mealType, average, stddev, regularity})
		stddevs = append(stddevs, stddev)
	}
	result.OverallScore = max(0, min(100, 100-float64(mean(stddevs)/1.2)))
	result.SampleSize = len(dates)
	result.Confidence = Confidence(result.SampleSize)
	return result, nil
}
