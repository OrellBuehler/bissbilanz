package imports

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// new Date(cell) reads ISO 8601 and, failing that, much free text. Of the latter
// this reads the ways a spreadsheet writes a date with a time: month first
// numbers (01.02.2026 is 2 January), year first numbers and English month names,
// and what it makes of a cell that only looks like a time or an amount: "7.30" is
// 30 July 2001, "5" 1 May 2001. It also reads odder strings ("abc 5", an hour
// without a colon); those are invalid here.

var isoForm = regexp.MustCompile(`^(?:[+-][0-9]{6}|[0-9]{4})(?:-[0-9]{2}(?:-[0-9]{2})?)?(?:[Tt ][0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:[Zz]|[+-][0-9]{2}(?::?[0-9]{2})?)?)?$`)

const (
	// Words that stand before the date: weekdays and the like.
	leading = `(?:[^0-9 ()]+ +)*?`
	sep     = `(?: *(?:\.+|/|,)[ ,]*-?|-,?| +)`
	month   = `([A-Za-z]{3,})`
	// Then a time of day, am or pm, and a zone.
	tail = `(?:(?:, *| +)([0-9]{1,2}):([0-9]{1,2})?(?::(?:([0-9]{1,2})(\.[0-9]+)?)?)?(?: +([AaPp])[Mm])?` +
		`(?: *(?:([Zz]|[Gg][Mm][Tt]|[Uu][Tt][Cc])? *([+-])([0-9]{1,2})(?::?([0-9]{2}))?|([Zz]|[Gg][Mm][Tt]|[Uu][Tt][Cc])| ([ECMPecmp][SDsd][Tt])))?)?` +
		`(?: *\([^()]*\))?$`
)

var (
	numeric  = regexp.MustCompile(`^` + leading + `-?([0-9]+)` + sep + `([0-9]{1,2})` + sep + `([0-9]+)` + `\.?` + tail)
	dayFirst = regexp.MustCompile(`^` + leading + `([0-9]+)(?:\. *|/|-| +)` + month + `(?:\.|/|-| +)([0-9]+)` + tail)
	monFirst = regexp.MustCompile(`^` + leading + month + `\.? +([0-9]{1,2})(?:, *| +)([0-9]+)` + tail)

	// One number beside another or a month name, or alone.
	numbers  = regexp.MustCompile(`^[-+./]*([0-9]+)(?:` + sep + `([0-9]+))?(?:\.*|[-/,])` + tail)
	dayMonth = regexp.MustCompile(`^` + leading + `([0-9]+)(?:\. *|/|-| +)` + month + `\.?` + tail)
	monthDay = regexp.MustCompile(`^` + leading + month + `(?:\. *|/|-| +)([0-9]+)` + tail)
)

// Nothing may be glued to am or pm.
var glued = regexp.MustCompile(`[0-9: ][AaPp][Mm][A-Za-z]`)

var usZones = map[string]int{"est": -5, "edt": -4, "cst": -6, "cdt": -5, "mst": -7, "mdt": -6, "pst": -8, "pdt": -7}

func monthNumber(word string) int {
	const names = "janfebmaraprmayjunjulaugsepoctnovdec"
	i := strings.Index(names, strings.ToLower(word[:3]))
	if i < 0 || i%3 != 0 {
		return 0
	}
	return i/3 + 1
}

func atoi(s string) int {
	n, err := strconv.Atoi(s)
	if err != nil && s != "" {
		return 1 << 30
	}
	return n
}

func namesMonth(words string) bool {
	return slices.ContainsFunc(strings.Fields(words), func(word string) bool {
		return len(word) >= 3 && monthNumber(word) > 0
	})
}

// oneBesideMonth reads a number beside a month name as its day where it can be one.
func oneBesideMonth(n, mon int) (year, month, day int) {
	if n >= 1 && n <= 31 {
		return 2001, mon, n
	}
	return n, mon, 1
}

// parseCellDate is new Date(cell) of a trimmed cell, false for an invalid date.
func parseCellDate(s string) (time.Time, bool) {
	if isoForm.MatchString(s) {
		if t, ok := js.ParseDate(s); ok {
			return t, true
		}
	}
	s = strings.Map(func(r rune) rune {
		if js.IsSpace(r) {
			return ' '
		}
		return r
	}, s)
	if glued.MatchString(s) {
		return time.Time{}, false
	}
	var year, mon, day int
	var rest []string
	if m := numeric.FindStringSubmatch(s); m != nil {
		// A month name before a numeric date makes new Date read the numbers
		// another way; such a cell is invalid here.
		if namesMonth(s[:strings.IndexAny(s, "0123456789")]) {
			return time.Time{}, false
		}
		a, b, c := atoi(m[1]), atoi(m[2]), atoi(m[3])
		if a > 31 || a == 0 {
			year, mon, day = a, b, c
		} else {
			mon, day, year = a, b, c
		}
		rest = m[4:]
	} else if m := dayFirst.FindStringSubmatch(s); m != nil {
		day, mon, year = atoi(m[1]), monthNumber(m[2]), atoi(m[3])
		if day > 31 {
			day, year = year, day
		}
		rest = m[4:]
	} else if m := monFirst.FindStringSubmatch(s); m != nil {
		mon, day, year = monthNumber(m[1]), atoi(m[2]), atoi(m[3])
		rest = m[4:]
	} else if m := numbers.FindStringSubmatch(s); m != nil {
		a, b := atoi(m[1]), atoi(m[2])
		switch {
		case m[2] == "" && a >= 1 && a <= 12:
			year, mon, day = 2001, a, 1
		case m[2] == "" && a == 0:
			year, mon, day = 2000, 1, 1
		case m[2] == "" && a > 31 && a <= 9999:
			year, mon, day = a, 1, 1
		case m[2] == "":
			return time.Time{}, false
		case a > 31 || a == 0:
			year, mon, day = a, b, 1
		default:
			year, mon, day = 2001, a, b
		}
		rest = m[3:]
	} else if m := dayMonth.FindStringSubmatch(s); m != nil {
		year, mon, day = oneBesideMonth(atoi(m[1]), monthNumber(m[2]))
		rest = m[3:]
	} else if m := monthDay.FindStringSubmatch(s); m != nil {
		year, mon, day = oneBesideMonth(atoi(m[2]), monthNumber(m[1]))
		rest = m[3:]
	} else {
		return time.Time{}, false
	}
	if mon < 1 || mon > 12 || day < 1 || day > 31 || year > 275_760 {
		return time.Time{}, false
	}
	if year < 100 {
		if year < 50 {
			year += 2000
		} else {
			year += 1900
		}
	}
	hour, minute, second := atoi(rest[0]), atoi(rest[1]), atoi(rest[2])
	millis := 0
	if rest[3] != "" {
		fraction, _ := strconv.ParseFloat("0"+rest[3], 64)
		millis = int(float64(fraction*1000) + 1e-9)
	}
	if hour > 24 || minute > 59 || second > 59 || (hour == 24 && minute+second+millis != 0) {
		return time.Time{}, false
	}
	if half := strings.ToLower(rest[4]); half != "" {
		if hour > 12 {
			return time.Time{}, false
		}
		hour %= 12
		if half == "p" {
			hour += 12
		}
	}
	offset := 0
	if rest[6] != "" {
		hours, minutes := atoi(rest[7]), atoi(rest[8])
		if len(rest[7]) == 2 && rest[8] == "" && hours > 24 {
			return time.Time{}, false
		}
		offset = hours*60 + minutes
		if rest[6] == "-" {
			offset = -offset
		}
	} else if zone := strings.ToLower(rest[10]); zone != "" {
		offset = usZones[zone] * 60
		if _, known := usZones[zone]; !known {
			return time.Time{}, false
		}
	}
	t := time.Date(year, time.Month(mon), day, hour, minute-offset, second, millis*int(time.Millisecond), time.UTC)
	if t.UnixMilli() > 8.64e15 {
		return time.Time{}, false
	}
	return t, true
}
