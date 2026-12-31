package analytics

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Presence is one row of coverageShare.
type Presence struct {
	Calories float64
	Present  bool
}

// CoverageShare is the calorie weighted share of rows carrying a nutrient, the
// share of the rows themselves on a day without calories.
func CoverageShare(rows []Presence) float64 {
	if len(rows) == 0 {
		return 0
	}
	kcal := total(rows, func(r Presence) float64 { return r.Calories })
	if kcal > 0 {
		return total(rows, func(r Presence) float64 {
			if r.Present {
				return r.Calories
			}
			return 0
		}) / kcal
	}
	present := 0
	for _, r := range rows {
		if r.Present {
			present++
		}
	}
	return float64(present) / float64(len(rows))
}

// NutrientEntry is one entry's values; a key it lacks is null.
type NutrientEntry struct {
	Date     string
	Calories float64
	Values   map[string]float64
}

// DayAggregate has no value for a nutrient no entry of the day carried.
type DayAggregate struct {
	Date     string             `json:"date"`
	Values   map[string]float64 `json:"values"`
	Coverage map[string]float64 `json:"coverage"`
	Calories float64            `json:"calories"`
}

// AggregateEntriesByDay is aggregateEntriesByDay.
func AggregateEntriesByDay(entries []NutrientEntry, keys []string) []DayAggregate {
	byDate := map[string][]NutrientEntry{}
	dates := []string{}
	for _, e := range entries {
		if _, seen := byDate[e.Date]; !seen {
			dates = append(dates, e.Date)
		}
		byDate[e.Date] = append(byDate[e.Date], e)
	}
	slices.SortStableFunc(dates, js.Compare)
	out := make([]DayAggregate, len(dates))
	for i, date := range dates {
		rows := byDate[date]
		day := DayAggregate{
			Date: date, Values: map[string]float64{}, Coverage: map[string]float64{},
			Calories: total(rows, func(r NutrientEntry) float64 { return r.Calories }),
		}
		presence := make([]Presence, len(rows))
		for _, key := range keys {
			sum, found := 0.0, false
			for j, row := range rows {
				v, ok := row.Values[key]
				if ok {
					sum += v
					found = true
				}
				presence[j] = Presence{row.Calories, ok}
			}
			if found {
				day.Values[key] = sum
			}
			day.Coverage[key] = CoverageShare(presence)
		}
		out[i] = day
	}
	return out
}
