package day

import (
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func object(v any) *js.Object {
	o, _ := v.(*js.Object)
	return o
}

func number(v any) *float64 {
	if f, ok := v.(float64); ok {
		return &f
	}
	return nil
}

func adjustment(v any) ActivityAdjustment {
	o := object(v)
	return ActivityAdjustment{Enabled: o.Get("enabled") == true, CreditPercent: o.Get("creditPercent").(float64)}
}

func TestActivityGoals(t *testing.T) {
	vectors.Replay(t, "adjust", func(a vectors.Args) (any, error) {
		v := a.Values()
		return AdjustGoalsForActivity(object(v[0]), number(v[1]), adjustment(v[2])), nil
	})
	vectors.Replay(t, "calorieGoal", func(a vectors.Args) (any, error) {
		v := a.Values()
		return AdjustCalorieGoalForActivity(number(v[0]), number(v[1]), adjustment(v[2])), nil
	})
	vectors.Replay(t, "options", func(a vectors.Args) (any, error) {
		var enabled *bool
		var percent *float64
		if o := object(a.Values()[0]); o != nil {
			if b, ok := o.Get("activityGoalAdjustment").(bool); ok {
				enabled = &b
			}
			percent = number(o.Get("activityCreditPercent"))
		}
		return ActivityAdjustmentOptions(enabled, percent), nil
	})
}

func TestTodayHero(t *testing.T) {
	vectors.Replay(t, "hero", func(a vectors.Args) (any, error) {
		var in HeroInput
		a.Into(&in)
		return TodayHero(in), nil
	})
}

func TestSectionOrder(t *testing.T) {
	for group, fn := range map[string]func([]string) []string{"order": NormalizeSectionOrder, "today": TodaySectionOrder} {
		vectors.Replay(t, group, func(a vectors.Args) (any, error) {
			var order []string
			a.Into(&order)
			return fn(order), nil
		})
	}
}

func TestFasting(t *testing.T) {
	replay := func(group string, fn func(a vectors.Args) (any, error)) { vectors.Replay(t, group, fn) }
	floats := func(a vectors.Args) []float64 {
		out := []float64{}
		for _, v := range a.Values() {
			out = append(out, v.(float64))
		}
		return out
	}
	replay("protocol", func(a vectors.Args) (any, error) { return ProtocolForHours(floats(a)[0]), nil })
	replay("clampHours", func(a vectors.Args) (any, error) { return ClampTargetHours(floats(a)[0]), nil })
	replay("clampStart", func(a vectors.Args) (any, error) { v := floats(a); return ClampStart(v[0], v[1]), nil })
	replay("progress", func(a vectors.Args) (any, error) { v := floats(a); return FastProgress(v[0], v[1], v[2]), nil })
	replay("duration", func(a vectors.Args) (any, error) { return FormatDuration(floats(a)[0]), nil })
	replay("clock", func(a vectors.Args) (any, error) { return FormatClock(floats(a)[0]), nil })
	replay("toInput", func(a vectors.Args) (any, error) { return ToDateTimeInput(floats(a)[0]), nil })
	replay("fromInput", func(a vectors.Args) (any, error) { return FromDateTimeInput(a.Values()[0].(string)), nil })
	replay("minutes", func(a vectors.Args) (any, error) {
		var from, to string
		a.Into(&from, &to)
		return DurationMinutes(from, to), nil
	})
	replay("reached", func(a vectors.Args) (any, error) {
		var f CompletedFast
		a.Into(&f)
		return FastReachedTarget(f), nil
	})
	replay("localDate", func(a vectors.Args) (any, error) {
		var ms float64
		var zone string
		a.Into(&ms, &zone)
		date, err := LocalDateOf(time.UnixMilli(int64(ms)), zone)
		return date, err
	})
	replay("dates", func(a vectors.Args) (any, error) {
		var f CompletedFast
		var zone string
		a.Into(&f, &zone)
		dates, err := FastLocalDates(f, zone)
		return dates, err
	})
	replay("overlaps", func(a vectors.Args) (any, error) {
		var f CompletedFast
		var date, zone string
		a.Into(&f, &date, &zone)
		on, err := FastOverlapsDate(f, date, zone)
		return on, err
	})
	replay("onDate", func(a vectors.Args) (any, error) {
		var fasts []CompletedFast
		var date, zone string
		a.Into(&fasts, &date, &zone)
		on, err := FastsOnDate(fasts, date, zone)
		return on, err
	})
	replay("summary", func(a vectors.Args) (any, error) {
		var fasts []CompletedFast
		var now float64
		a.Into(&fasts, &now)
		return SummarizeFasts(fasts, now), nil
	})
}
