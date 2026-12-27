package zod

import (
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The refinements also see strings that already failed their format check, and
// JavaScriptCore reads many of those as dates. js.ParseDate covers ISO 8601;
// these are the further forms reproduced here: a bare number, loose
// year-month-day with an optional time, month-day with or without a year, and surrounding space.
// Anything more exotic counts as an invalid date, which changes nothing but
// whether a second issue joins the format issue.
var (
	bareNumber = regexp.MustCompile(`^-?([0-9]+)$`)
	looseDate  = regexp.MustCompile(`^([0-9]+)[-/]([0-9]{1,2})(?:[-/]([0-9]{1,2}))?(?: +([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?)?$`)
	monthFirst = regexp.MustCompile(`^([0-9]{1,2})[-/]([0-9]{1,2})(?:[-/]([0-9]+))?$`)
)

func shortYear(year int) int {
	switch {
	case year < 50:
		return year + 2000
	case year < 100:
		return year + 1900
	}
	return year
}

func jsDate(s string) (time.Time, bool) {
	if t, ok := js.ParseDate(s); ok {
		return t, true
	}
	trimmed := strings.Trim(s, " \t\n\r")
	// Space around a date with a time part makes JavaScriptCore give up.
	if trimmed != s && strings.ContainsAny(trimmed, "Tt") {
		return time.Time{}, false
	}
	s = trimmed
	if day, ok := strings.CutSuffix(s, "Z"); ok && len(day) == len("2006-01-02") {
		if t, ok := js.ParseDate(day); ok {
			return t, true
		}
	}
	date := func(y, m, d, hh, mm, ss int) (time.Time, bool) {
		if m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59 || y > 275760 {
			return time.Time{}, false
		}
		return time.Date(y, time.Month(m), d, hh, mm, ss, 0, time.UTC), true
	}
	n := func(text string) int {
		v, err := strconv.Atoi(text)
		if err != nil && text != "" {
			return 1 << 30
		}
		return v
	}
	if m := bareNumber.FindStringSubmatch(s); m != nil {
		switch v := n(m[1]); {
		case v == 0:
			return date(2000, 1, 1, 0, 0, 0)
		case v <= 12:
			return date(2001, v, 1, 0, 0, 0)
		case v < 32:
			return time.Time{}, false
		default:
			return date(shortYear(v), 1, 1, 0, 0, 0)
		}
	}
	if m := monthFirst.FindStringSubmatch(s); m != nil && n(m[1]) >= 1 && n(m[1]) <= 12 {
		year := 2001
		if m[3] != "" {
			year = shortYear(n(m[3]))
		}
		return date(year, n(m[1]), n(m[2]), 0, 0, 0)
	}
	if m := looseDate.FindStringSubmatch(s); m != nil && (n(m[1]) >= 32 || n(m[1]) == 0) {
		day := 1
		if m[3] != "" {
			day = n(m[3])
		}
		return date(shortYear(n(m[1])), n(m[2]), day, n(m[4]), n(m[5]), n(m[6]))
	}
	if t, ok := js.ParseDate(s); ok {
		return t, true
	}
	return time.Time{}, false
}
