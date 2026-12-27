package analytics_test

import (
	"math"
	"testing"

	a "github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func number(v float64, ok bool) any { return vectors.OrNull(v, ok) }

func TestMath(t *testing.T) {
	vectors.Replay(t, "minuteAngles", func(args vectors.Args) (any, error) {
		var m float64
		args.Into(&m)
		angle := float64(float64(2*math.Pi*m) / 1440)
		return []float64{js.Sin(angle), js.Cos(angle)}, nil
	})
	for name, fn := range map[string]func(float64) float64{"exp": js.Exp, "log": js.Log} {
		vectors.Replay(t, name, func(args vectors.Args) (any, error) {
			var x float64
			args.Into(&x)
			return fn(x), nil
		})
	}
}

// sparse decodes a nutrient entry, whose values lie beside date and calories.
func sparse(row map[string]any) a.NutrientEntry {
	e := a.NutrientEntry{Values: map[string]float64{}}
	for k, v := range row {
		switch {
		case k == "date":
			e.Date = v.(string)
		case k == "calories":
			e.Calories = v.(float64)
		case v != nil:
			e.Values[k] = v.(float64)
		}
	}
	return e
}

func ordered(values map[string]float64, keys []string) *js.Object {
	o := js.NewObject()
	for _, k := range keys {
		v, ok := values[k]
		o.Set(k, vectors.OrNull(v, ok))
	}
	return o
}

func TestVectors(t *testing.T) {
	groups := map[string]func(args vectors.Args) (any, error){
		"coverage": func(args vectors.Args) (any, error) {
			var rows []a.Presence
			args.Into(&rows)
			return a.CoverageShare(rows), nil
		},
		"confidence": func(args vectors.Args) (any, error) {
			var n int
			args.Into(&n)
			return a.Confidence(n), nil
		},
		"days": func(args vectors.Args) (any, error) {
			var rows []map[string]any
			var keys []string
			args.Into(&rows, &keys)
			entries := make([]a.NutrientEntry, len(rows))
			for i, row := range rows {
				entries[i] = sparse(row)
			}
			out := []any{}
			for _, d := range a.AggregateEntriesByDay(entries, keys) {
				o := js.NewObject()
				o.Set("date", d.Date)
				o.Set("values", ordered(d.Values, keys))
				o.Set("coverage", ordered(d.Coverage, keys))
				o.Set("calories", d.Calories)
				out = append(out, o)
			}
			return out, nil
		},
		"minutes": func(args vectors.Args) (any, error) {
			var iso, zone string
			args.Into(&iso, &zone)
			m, ok, err := a.LocalMinutesOfDay(iso, zone)
			return vectors.OrNull(m, ok), err
		},
		"eatingDay": func(args vectors.Args) (any, error) {
			var iso, zone string
			args.Into(&iso, &zone)
			p, ok, err := a.EatingDayOf(iso, zone)
			return vectors.OrNull(p, ok), err
		},
		"circularMean": func(args vectors.Args) (any, error) {
			var v []float64
			args.Into(&v)
			mean, ok := a.CircularMeanMinutes(v)
			return vectors.OrNull(js.ToFixed(mean, 9), ok), nil
		},
		"circularStd": func(args vectors.Args) (any, error) {
			var v []float64
			args.Into(&v)
			return a.CircularStdMinutes(v), nil
		},
		"regularity": func(args vectors.Args) (any, error) {
			var e []a.MealTime
			var zone string
			args.Into(&e, &zone)
			return a.ComputeMealRegularity(e, zone)
		},
		"timing": func(args vectors.Args) (any, error) {
			var e []a.TimedEntry
			var zone string
			args.Into(&e, &zone)
			return a.ExtractMealTimingPatterns(e, zone)
		},
		"frontLoading": func(args vectors.Args) (any, error) {
			var e []a.TimedEntry
			var zone string
			var cutoff int
			args.Into(&e, &zone, &cutoff)
			return a.ComputeCalorieFrontLoading(e, zone, cutoff)
		},
		"cycling": func(args vectors.Args) (any, error) {
			var days []a.DayTotals
			args.Into(&days)
			calories := make([]float64, len(days))
			for i, d := range days {
				calories[i] = d.Calories
			}
			return a.ComputeCalorieCycling(calories), nil
		},
		"weekday": func(args vectors.Args) (any, error) {
			var days []a.DayTotals
			args.Into(&days)
			return a.ComputeWeekdayWeekendSplit(days), nil
		},
		"diversity": func(args vectors.Args) (any, error) {
			var e []a.FoodEntry
			args.Into(&e)
			return a.ComputeFoodDiversity(e), nil
		},
		"distribution": func(args vectors.Args) (any, error) {
			var e []a.ProteinEntry
			var threshold float64
			args.Into(&e, &threshold)
			return a.ComputeProteinDistribution(e, threshold), nil
		},
		"threshold": func(args vectors.Args) (any, error) {
			var w *float64
			args.Into(&w)
			return a.ProteinPerMealThreshold(w), nil
		},
		"perDay": func(args vectors.Args) (any, error) {
			var e []a.ProteinEntry
			var w *float64
			var order []string
			args.Into(&e, &w, &order)
			return a.ComputeProteinPerDay(e, w, order), nil
		},
		"niacin": func(args vectors.Args) (any, error) {
			var key string
			var amount *float64
			var protein float64
			args.Into(&key, &amount, &protein)
			return a.ReferenceIntake(key, amount, protein), nil
		},
		"set": func(args vectors.Args) (any, error) {
			var v string
			args.Into(&v)
			return a.NutrientReferenceSet(v), nil
		},
		"customValue": func(args vectors.Args) (any, error) {
			v := args.Values()
			return number(a.CustomReferenceValue(v[0].(string), v[1])), nil
		},
		"table": func(args vectors.Args) (any, error) {
			v := args.Values()
			custom, _ := v[1].(*js.Object)
			return a.NutrientReferenceTable(v[0].(string), custom), nil
		},
		"reference": func(args vectors.Args) (any, error) {
			var e a.RDAEntry
			var sex string
			var calories *float64
			args.Into(&e, &sex, &calories)
			return a.ReferenceFor(e, sex, calories), nil
		},
		"assess": func(args vectors.Args) (any, error) {
			var e a.RDAEntry
			var intake float64
			var sex string
			var calories *float64
			args.Into(&e, &intake, &sex, &calories)
			return a.AssessAdequacy(e, intake, sex, calories), nil
		},
		"estimate": func(args vectors.Args) (any, error) {
			var days []a.IntakeDay
			var supplemented bool
			args.Into(&days, &supplemented)
			e, ok := a.EstimateIntake(days, supplemented)
			return vectors.OrNull(e, ok), nil
		},
		"lowerBound": func(args vectors.Args) (any, error) {
			var verdict, kind string
			args.Into(&verdict, &kind)
			return a.LowerBoundVerdict(verdict, kind), nil
		},
		"p": func(args vectors.Args) (any, error) {
			var x, df float64
			args.Into(&x, &df)
			return a.StudentTwoSidedP(x, df), nil
		},
		"t95": func(args vectors.Args) (any, error) {
			var df float64
			args.Into(&df)
			return a.StudentT95(df), nil
		},
		"welch": func(args vectors.Args) (any, error) {
			var x, y []float64
			args.Into(&x, &y)
			return a.WelchTTest(x, y), nil
		},
		"measured": func(args vectors.Args) (any, error) {
			var s []a.DatedWeight
			args.Into(&s)
			return a.MeasuredWeights(s), nil
		},
		"calorieRange": func(args vectors.Args) (any, error) {
			var estimate, perKg float64
			var points []a.DayPoint
			args.Into(&estimate, &points, &perKg)
			r, ok := a.RangeOfCalories(estimate, points, perKg)
			return vectors.OrNull(r, ok), nil
		},
		"movingAverage": func(args vectors.Args) (any, error) {
			var e []a.WeightInput
			var window int
			args.Into(&e, &window)
			return a.WeightMovingAverage(e, window), nil
		},
		"calculate": func(args vectors.Args) (any, error) {
			var in a.MaintenanceInput
			args.Into(&in)
			r, ok := a.CalculateMaintenance(in)
			return vectors.OrNull(r, ok), nil
		},
		"smoothed": func(args vectors.Args) (any, error) {
			var w []a.MaintenanceWeight
			var days float64
			args.Into(&w, &days)
			return a.SmoothedWeightChange(w, days), nil
		},
		"range": func(args vectors.Args) (any, error) {
			var w []a.MaintenanceWeight
			var kcal float64
			var ratio *float64
			args.Into(&w, &kcal, &ratio)
			r, ok := a.MaintenanceRange(w, kcal, ratio)
			return vectors.OrNull(r, ok), nil
		},
		"report": func(args vectors.Args) (any, error) {
			var in a.MaintenanceReportInput
			args.Into(&in)
			report, refusal := a.BuildMaintenanceReport(in)
			if refusal != nil {
				return refusal, nil
			}
			return report, nil
		},
		"average": func(args vectors.Args) (any, error) {
			var days []nutrition.Totals
			args.Into(&days)
			return a.AverageTotals(days), nil
		},
	}
	for name, fn := range groups {
		vectors.Replay(t, name, fn)
	}
}

// Infinity and NaN have no JSON spelling, so no vector can carry them.
func TestMathSpecials(t *testing.T) {
	inf, nan := math.Inf(1), math.NaN()
	for name, c := range map[string][2]float64{
		"exp -inf": {js.Exp(-inf), 0},
		"exp inf":  {js.Exp(inf), inf},
		"exp nan":  {js.Exp(nan), nan},
		"log inf":  {js.Log(inf), inf},
		"log nan":  {js.Log(nan), nan},
		"cos inf":  {js.Cos(inf), nan},
		"sin nan":  {js.Sin(nan), nan},
		"atan2":    {js.Atan2(0, 1), 0},
	} {
		if c[0] != c[1] && !(math.IsNaN(c[0]) && math.IsNaN(c[1])) {
			t.Errorf("%s = %v, want %v", name, c[0], c[1])
		}
	}
}
