package analytics

// src/lib/utils/maintenance.ts and utils/stats.ts.

import (
	"cmp"
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

type MaintenanceInput struct {
	WeightChangeKg   float64
	AvgDailyCalories float64
	Days             float64
	// MuscleRatio is DefaultMuscleRatio when nil.
	MuscleRatio *float64
}

type MaintenanceResult struct {
	MaintenanceCalories float64 `json:"maintenanceCalories"`
	DailyDeficit        float64 `json:"dailyDeficit"`
	TotalEnergyBalance  float64 `json:"totalEnergyBalance"`
	FatMassKg           float64 `json:"fatMassKg"`
	MuscleMassKg        float64 `json:"muscleMassKg"`
	FatCalories         float64 `json:"fatCalories"`
	MuscleCalories      float64 `json:"muscleCalories"`
	AvgDailyCalories    float64 `json:"avgDailyCalories"`
	WeightChangeKg      float64 `json:"weightChangeKg"`
	Days                float64 `json:"days"`
	MuscleRatio         float64 `json:"muscleRatio"`
}

func ratioOr(ratio *float64) float64 {
	if ratio == nil {
		return DefaultMuscleRatio
	}
	return *ratio
}

// CalculateMaintenance is calculateMaintenance.
func CalculateMaintenance(input MaintenanceInput) (MaintenanceResult, bool) {
	change, days, ratio := input.WeightChangeKg, input.Days, ratioOr(input.MuscleRatio)
	if days <= 0 || input.AvgDailyCalories < 0 {
		return MaintenanceResult{}, false
	}
	fatMass := float64(math.Abs(change) * float64(1-ratio))
	muscleMass := float64(math.Abs(change) * ratio)
	fat := float64(fatMass * KcalPerKgFat)
	muscle := float64(muscleMass * KcalPerKgMuscle)
	sign := 0.0
	if change < 0 {
		sign = 1
	} else if change > 0 {
		sign = -1
	}
	balance := float64(float64(fat+muscle) * sign)
	deficit := 0.0
	if days > 0 {
		deficit = float64(balance / days)
	}
	return MaintenanceResult{
		js.Round(float64(input.AvgDailyCalories + deficit)), js.Round(deficit), js.Round(balance),
		nutrition.Round2(fatMass), nutrition.Round2(muscleMass), js.Round(fat), js.Round(muscle),
		js.Round(input.AvgDailyCalories), change, days, ratio,
	}, true
}

// MaintenanceEntry is an entry's per serving calories.
type MaintenanceEntry struct {
	Date     string
	Calories *float64
	Servings float64
}

// MaintenanceWeight is a weighing; an empty EntryDate is none.
type MaintenanceWeight struct {
	WeightKg  float64
	EntryDate string
}

type MaintenanceReportInput struct {
	Entries []MaintenanceEntry
	// Weights are sorted by date, the oldest first.
	Weights            []MaintenanceWeight
	FastingDays        []string
	StartDate, EndDate string
	MuscleRatio        *float64
}

type MaintenanceEstimate struct {
	MaintenanceResult
	RangeLow  *float64 `json:"rangeLow"`
	RangeHigh *float64 `json:"rangeHigh"`
}

type MaintenanceMeta struct {
	WeightEntries int     `json:"weightEntries"`
	FoodEntryDays int     `json:"foodEntryDays"`
	TotalDays     float64 `json:"totalDays"`
	Coverage      float64 `json:"coverage"`
	FirstWeight   float64 `json:"firstWeight"`
	LastWeight    float64 `json:"lastWeight"`
	StartDate     string  `json:"startDate"`
	EndDate       string  `json:"endDate"`
}

type MaintenanceReport struct {
	Result MaintenanceEstimate `json:"result"`
	Meta   MaintenanceMeta     `json:"meta"`
}

// MaintenanceError says why there is no report: "insufficient_data",
// "invalid_range" or "calculation_failed".
type MaintenanceError struct {
	Code    string `json:"error"`
	Message string `json:"message"`
}

const anchorWindowDays = 7

type WeightChange struct {
	FirstWeight    float64 `json:"firstWeight"`
	LastWeight     float64 `json:"lastWeight"`
	WeightChangeKg float64 `json:"weightChangeKg"`
}

// SmoothedWeightChange is smoothedWeightChange; it needs at least one weight.
func SmoothedWeightChange(weights []MaintenanceWeight, days float64) WeightChange {
	first, last := weights[0].WeightKg, weights[len(weights)-1].WeightKg
	raw := WeightChange{first, last, last - first}
	dated := make([]DayPoint, len(weights))
	for i, w := range weights {
		if w.EntryDate == "" {
			return raw
		}
		dated[i] = DayPoint{Day: EpochDay(w.EntryDate + "T00:00:00Z"), Value: w.WeightKg}
	}
	slices.SortStableFunc(dated, func(a, b DayPoint) int {
		// An unreadable date compares as equal, like the NaN of the original.
		if d := a.Day - b.Day; !math.IsNaN(d) {
			return cmp.Compare(d, 0)
		}
		return 0
	})
	firstDay, lastDay := dated[0].Day, dated[len(dated)-1].Day
	var head, tail []DayPoint
	for _, w := range dated {
		if w.Day < firstDay+anchorWindowDays {
			head = append(head, w)
		}
		if w.Day > lastDay-anchorWindowDays {
			tail = append(tail, w)
		}
	}
	headDay, headWeight := meansOf(head)
	tailDay, tailWeight := meansOf(tail)
	separation := float64(tailDay - headDay)
	if separation <= 0 {
		return raw
	}
	return WeightChange{headWeight, tailWeight, float64(float64(tailWeight-headWeight)*days) / separation}
}

// MaintenanceRange is maintenanceRange.
func MaintenanceRange(weights []MaintenanceWeight, maintenanceCalories float64, muscleRatio *float64) (CalorieRange, bool) {
	ratio := ratioOr(muscleRatio)
	var dated []DatedWeight
	for _, w := range weights {
		if w.EntryDate != "" {
			dated = append(dated, DatedWeight{w.EntryDate, &w.WeightKg})
		}
	}
	if len(dated) < len(weights) {
		return CalorieRange{}, false
	}
	points := MeasuredWeights(dated)
	if len(points) < 3 || points[len(points)-1].Day-points[0].Day+1 < TDEERoughMinSpanDays {
		return CalorieRange{}, false
	}
	kcalPerKg := float64(float64((1-ratio)*KcalPerKgFat) + float64(ratio*KcalPerKgMuscle))
	return RangeOfCalories(maintenanceCalories, points, kcalPerKg)
}

// BuildMaintenanceReport is buildMaintenanceReport: one of the two is nil.
func BuildMaintenanceReport(input MaintenanceReportInput) (*MaintenanceReport, *MaintenanceError) {
	if len(input.Weights) < 2 {
		return nil, &MaintenanceError{"insufficient_data", "At least 2 weight entries are required in the selected range"}
	}
	daily := map[string]float64{}
	order := []string{}
	add := func(date string, kcal float64) {
		if _, seen := daily[date]; !seen {
			order = append(order, date)
		}
		daily[date] += kcal
	}
	for _, e := range input.Entries {
		kcal := 0.0
		if e.Calories != nil {
			kcal = *e.Calories
		}
		add(e.Date, float64(kcal*e.Servings))
	}
	for _, date := range input.FastingDays {
		if _, seen := daily[date]; !seen {
			add(date, 0)
		}
	}
	if len(order) == 0 {
		return nil, &MaintenanceError{"insufficient_data", "No food entries found in the selected range"}
	}
	days := daysBetween(input.StartDate, input.EndDate)
	if days <= 0 {
		return nil, &MaintenanceError{"invalid_range", "End date must be after start date"}
	}
	inclusive := days + 1
	calories := total(order, func(date string) float64 { return daily[date] })
	change := SmoothedWeightChange(input.Weights, days)
	result, ok := CalculateMaintenance(MaintenanceInput{
		change.WeightChangeKg, calories / float64(len(order)), days, input.MuscleRatio,
	})
	if !ok {
		return nil, &MaintenanceError{"calculation_failed", "Could not calculate maintenance calories"}
	}
	estimate := MaintenanceEstimate{MaintenanceResult: result}
	if r, ok := MaintenanceRange(input.Weights, result.MaintenanceCalories, input.MuscleRatio); ok {
		estimate.RangeLow, estimate.RangeHigh = &r.Low, &r.High
	}
	return &MaintenanceReport{estimate, MaintenanceMeta{
		len(input.Weights), len(order), inclusive, float64(len(order)) / inclusive,
		change.FirstWeight, change.LastWeight, input.StartDate, input.EndDate,
	}}, nil
}

// daysBetween is NaN where a date cannot be read; dates.Between panics there.
func daysBetween(start, end string) float64 {
	a, okA := js.ParseDate(start + "T00:00:00Z")
	b, okB := js.ParseDate(end + "T00:00:00Z")
	if !okA || !okB {
		return math.NaN()
	}
	return js.Round((js.Millis(b) - js.Millis(a)) / 86_400_000)
}

// AverageTotals is averageTotals of utils/stats.ts.
func AverageTotals(days []nutrition.Totals) nutrition.Totals {
	if len(days) == 0 {
		return nutrition.Totals{}
	}
	var sum nutrition.Totals
	for _, d := range days {
		sum = sum.Add(d)
	}
	n := float64(len(days))
	return nutrition.Round(nutrition.Totals{
		Calories: sum.Calories / n, Protein: sum.Protein / n, Carbs: sum.Carbs / n, Fat: sum.Fat / n, Fiber: sum.Fiber / n,
	})
}
