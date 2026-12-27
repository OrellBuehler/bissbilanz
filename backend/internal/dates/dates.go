// Package dates works on calendar days written YYYY-MM-DD.
package dates

import (
	"regexp"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const layout = "2006-01-02"

// Parse is midnight UTC of a day; false for what is none.
func Parse(day string) (time.Time, bool) { return js.ParseDate(day + "T00:00:00Z") }

// mustParse is for days that were validated before: a bad one throws a RangeError
// in the original, which the caller's request answers with a 500.
func mustParse(day string) time.Time {
	t, ok := Parse(day)
	if !ok {
		panic("Invalid Date: " + day)
	}
	return t
}

// Shift is shiftDate.
func Shift(day string, days int) string {
	return js.ISOString(mustParse(day).AddDate(0, 0, days))[:10]
}

// In is the calendar day of an instant in a zone.
func In(t time.Time, zone string) (string, error) {
	at, err := intl.Zone(zone)
	if err != nil {
		return "", err
	}
	return t.In(at).Format(layout), nil
}

// Today is todayInTimeZone.
func Today(zone string) (string, error) { return In(clock.Now(), zone) }

var form = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`)

// IsValid is isValidIsoDate.
func IsValid(day string) bool {
	if !form.MatchString(day) {
		return false
	}
	t, ok := Parse(day)
	return ok && t.Format(layout) == day
}

// Between is daysBetween.
func Between(start, end string) int {
	return int(js.Round(mustParse(end).Sub(mustParse(start)).Hours() / 24))
}

// Weekday is getDayOfWeek, 0 for Sunday.
func Weekday(day string) int { return int(mustParse(day).Weekday()) }

// Month is getMonthDays; month runs from 0 to 11.
func Month(year, month int) (first, last time.Time, days []string) {
	first = time.Date(year, time.Month(month+1), 1, 0, 0, 0, 0, time.UTC)
	last = time.Date(year, time.Month(month+2), 0, 0, 0, 0, 0, time.UTC)
	for d := first; !d.After(last); d = d.AddDate(0, 0, 1) {
		days = append(days, d.Format(layout))
	}
	return first, last, days
}
