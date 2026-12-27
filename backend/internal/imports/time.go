package imports

import (
	"math"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// dateUTC is Date.UTC in milliseconds: a year below 100 is one of the 20th
// century, and parts past their end carry over.
func dateUTC(year, month, day, hour, minute, second float64) float64 {
	year = math.Trunc(year)
	if year >= 0 && year <= 99 {
		year += 1900
	}
	for _, part := range []float64{year, month, day, hour, minute, second} {
		if math.Abs(part) > 1e9 {
			return math.NaN()
		}
	}
	t := time.Date(int(year), time.Month(int(month)+1), int(day), int(hour), int(minute), int(second), 0, time.UTC)
	return float64(t.Unix()) * 1000
}

// ZonedTimeToInstant is zonedTimeToInstant: the instant a wall clock time on a
// day is in a zone. It fails only for a zone nobody knows.
func ZonedTimeToInstant(isoDate, clock, zone string) (string, bool, error) {
	numbers := func(s, separator string, n int) []float64 {
		parts := strings.Split(s, separator)
		out := make([]float64, n)
		for i := range out {
			out[i] = math.NaN()
			if i < len(parts) {
				out[i] = js.ParseNumber(parts[i])
			}
		}
		return out
	}
	of, on := numbers(clock, ":", 2), numbers(isoDate, "-", 3)
	for _, v := range append(append([]float64{}, of...), on...) {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return "", false, nil
		}
	}
	asUTC := dateUTC(on[0], math.Trunc(on[1])-1, on[2], of[0], of[1], 0)
	if !(math.Abs(asUTC) <= 8.64e15) {
		return "", false, nil
	}
	at, err := intl.Zone(zone)
	if err != nil {
		return "", false, err
	}
	offsetAt := func(ms float64) float64 {
		t := js.FromMillis(ms).In(at)
		year := t.Year()
		// Intl names the years before year 1 by their era.
		if year <= 0 {
			year = 1 - year
		}
		return dateUTC(float64(year), float64(t.Month()-1), float64(t.Day()),
			float64(t.Hour()), float64(t.Minute()), float64(t.Second())) - ms
	}
	timestamp := asUTC - offsetAt(asUTC)
	if corrected := asUTC - offsetAt(timestamp); corrected != timestamp {
		timestamp = corrected
	}
	return js.ISOString(js.FromMillis(timestamp)), true, nil
}
