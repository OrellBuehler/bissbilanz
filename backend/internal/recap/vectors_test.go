package recap_test

import (
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/recap"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

// compact is how the recorder keeps a diary: rows of numbers.
type compact struct {
	Year        int
	TimeZone    string
	WaterGoalML float64 `json:"waterGoalMl"`
	Earlier     recap.Earlier
	Meals       []string
	Foods       [][2]*string
	Entries     [][]*float64
	Weights     [][2]float64
	Sleep       [][]*float64
	Supplements [][2]any
	Water       [][2]float64
	Fasts       [][2]float64
}

func expand(c compact) recap.Input {
	start := time.Date(c.Year, 1, 1, 0, 0, 0, 0, time.UTC)
	date := func(day float64) string { return start.AddDate(0, 0, int(day)).Format("2006-01-02") }
	at := func(minute float64) string {
		return js.ISOString(start.Add(time.Duration(minute * float64(time.Minute))))
	}
	of := func(day float64, minute *float64) *string {
		if minute == nil {
			return nil
		}
		s := at(day*1440 + *minute)
		return &s
	}
	in := recap.Input{Year: c.Year, TimeZone: c.TimeZone, WaterGoalML: c.WaterGoalML, Earlier: c.Earlier}
	for _, e := range c.Entries {
		food := c.Foods[int(*e[2])]
		in.Entries = append(in.Entries, recap.Entry{
			Date: date(*e[0]), Meal: c.Meals[int(*e[1])], Food: food[0], Name: food[1], Calories: *e[3], Protein: *e[4],
			Carbs: *e[5], Fat: *e[6], Fiber: *e[7], EatenAt: of(*e[0], e[8]), Supplement: *e[9] == 1,
		})
	}
	for _, w := range c.Weights {
		in.Weights = append(in.Weights, recap.Weighing{Date: date(w[0]), Kg: w[1]})
	}
	for _, n := range c.Sleep {
		in.Sleep = append(in.Sleep, recap.Night{Date: date(*n[0]), Minutes: *n[1], Bedtime: of(*n[0], n[2]), WakeTime: of(*n[0], n[3])})
	}
	for _, s := range c.Supplements {
		in.Supplements = append(in.Supplements, recap.Supplement{Date: date(s[0].(float64)), Name: s[1].(string)})
	}
	for _, w := range c.Water {
		in.Water = append(in.Water, recap.Water{Date: date(w[0]), ML: w[1]})
	}
	for _, f := range c.Fasts {
		in.Fasts = append(in.Fasts, recap.Fast{StartedAt: at(f[0]), EndedAt: at(f[0] + f[1])})
	}
	return in
}

func TestVectors(t *testing.T) {
	vectors.Replay(t, "years", func(args vectors.Args) (any, error) {
		var c compact
		args.Into(&c)
		return recap.Build(expand(c))
	})
	for _, group := range []string{"input", "odd"} {
		vectors.Replay(t, group, func(args vectors.Args) (any, error) {
			var in recap.Input
			args.Into(&in)
			return recap.Build(in)
		})
	}
	vectors.Replay(t, "habit", func(args vectors.Args) (any, error) {
		var habit string
		var days []int
		var weeks int
		args.Into(&habit, &days, &weeks)
		return recap.IsHabit(habit, days, weeks), nil
	})
	vectors.Replay(t, "activeWeeks", func(args vectors.Args) (any, error) {
		var days []int
		args.Into(&days)
		return recap.ActiveWeeks(days), nil
	})
	vectors.Replay(t, "dates", func(args vectors.Args) (any, error) {
		var year int
		var today string
		args.Into(&year, &today)
		announced, ok := recap.Announced(today)
		return []any{recap.UnlocksOn(year), recap.SettlesOn(year), recap.IsUnlocked(year, today), recap.IsSettled(year, today), vectors.OrNull(announced, ok)}, nil
	})
}
