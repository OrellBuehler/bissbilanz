package imports_test

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/imports"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	text := func(fn func(string) any) func(vectors.Args) (any, error) {
		return func(args vectors.Args) (any, error) {
			var s string
			args.Into(&s)
			return fn(s), nil
		}
	}
	groups := map[string]func(args vectors.Args) (any, error){
		"rows":     text(func(s string) any { return imports.ParseRows(s) }),
		"day":      text(func(s string) any { return vectors.OrNull(imports.ParseDay(s)) }),
		"calendar": text(func(s string) any { return imports.IsCalendarDate(s) }),
		"number":   text(func(s string) any { return vectors.OrNull(imports.ParseNumber(s)) }),
		"time":     text(func(s string) any { return vectors.OrNull(imports.ParseTimeCell(s)) }),
		"time2":    text(func(s string) any { return vectors.OrNull(imports.ParseTimeCell(s)) }),
		"duration": func(args vectors.Args) (any, error) {
			var s string
			var minutes bool
			args.Into(&s, &minutes)
			return vectors.OrNull(imports.ParseDuration(s, minutes)), nil
		},
		"between": func(args vectors.Args) (any, error) {
			var from, to string
			args.Into(&from, &to)
			return vectors.OrNull(imports.DurationBetween(from, to)), nil
		},
		"weight": text(func(s string) any { return imports.ParseWeightCSV(s) }),
		"sleep":  text(func(s string) any { return imports.ParseSleepCSV(s) }),
		"zoned": func(args vectors.Args) (any, error) {
			var date, clock, zone string
			args.Into(&date, &clock, &zone)
			instant, ok, err := imports.ZonedTimeToInstant(date, clock, zone)
			return vectors.OrNull(instant, ok), err
		},
	}
	for name, fn := range groups {
		vectors.Replay(t, name, fn)
	}
}

// new Date reads these as another day than the numbers say (2003 for the first),
// so they are refused.
func TestMonthNameBeforeNumericDate(t *testing.T) {
	for _, cell := range []string{"Mar 05.03.2026", "Sept 05.03.2026 22:45", "Mar 5 22.45"} {
		if got, ok := imports.ParseTimeCell(cell); ok {
			t.Errorf("%q read as %s", cell, got)
		}
	}
}
