package js

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// A Date is a time.Time in UTC, cut to whole milliseconds.

// FromMillis is new Date(ms).
func FromMillis(ms float64) time.Time { return time.UnixMilli(int64(ms)).UTC() }

func Millis(t time.Time) float64 { return float64(t.UnixMilli()) }

// Trunc drops what a Date cannot hold.
func Trunc(t time.Time) time.Time { return time.UnixMilli(t.UnixMilli()).UTC() }

// ISOString is Date.prototype.toISOString.
func ISOString(t time.Time) string {
	t = Trunc(t)
	if y := t.Year(); y < 0 || y > 9999 {
		sign := '+'
		if y < 0 {
			sign, y = '-', -y
		}
		return fmt.Sprintf("%c%06d", sign, y) + t.Format("-01-02T15:04:05.000Z")
	}
	return t.Format("2006-01-02T15:04:05.000Z")
}

const maxDateMillis = 8.64e15

// ParseDate is Date.parse, false for NaN. It reads the ISO 8601 forms of
// ECMAScript as JavaScriptCore does, PostgreSQL's text form of a timestamptz and
// the common RFC 1123 forms; the server runs in UTC, so a local time is UTC. A
// whole number is read too ("2" is February 2001); the engine's guesses for
// other free text ("1.5", "Mar 2 10 PM") are not reproduced: every client sends
// ISO 8601.
func ParseDate(s string) (time.Time, bool) {
	if t, ok := parseISO(s); ok {
		return t, true
	}
	s = strings.TrimSpace(s)
	if t, ok, is := parseNumberDate(s); is {
		return t, ok
	}
	for _, layout := range []string{
		time.RFC1123, time.RFC1123Z, "Mon, _2 Jan 2006 15:04:05 MST", "Mon, _2 Jan 2006 15:04:05 -0700",
		"_2 Jan 2006 15:04:05 -0700", "_2 Jan 2006 15:04:05 MST", "_2 Jan 2006 15:04:05", "_2 Jan 2006",
		"Mon Jan _2 2006 15:04:05 GMT-0700", "Mon Jan _2 2006 15:04:05", "Mon Jan _2 2006",
		"Mon Jan _2 2006 15:04:05 GMT-0700 (MST)", "Jan _2, 2006 15:04:05", "Jan _2, 2006", "January _2, 2006", "2006/01/02 15:04:05", "2006/01/02",
		"2006-1-2", "2006-1", "2006-1-2 15:04:05", "2006-1-2 15:04", "2006-1-2 15:04:05 MST",
		"01/02/2006 15:04:05", "01/02/2006", "1/2/2006",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return Trunc(t.UTC()), true
		}
	}
	return time.Time{}, false
}

// parseNumberDate is JavaScriptCore's reading of a whole number, sign ignored: a
// month of 2001 up to 12, then a year, with the century added below 100.
func parseNumberDate(s string) (t time.Time, ok, is bool) {
	digits := s
	if digits != "" && (digits[0] == '+' || digits[0] == '-') {
		digits = digits[1:]
	}
	if digits == "" || strings.Trim(digits, "0123456789") != "" {
		return time.Time{}, false, false
	}
	// Past the last year of a Date, and past an int.
	v, err := strconv.Atoi(digits)
	if err != nil || v > 275760 {
		return time.Time{}, false, true
	}
	year, month := v, 1
	switch {
	case v == 0:
		year = 2000
	case v <= 12:
		year, month = 2001, v
	case v < 32:
		return time.Time{}, false, true
	case v < 50:
		year = 2000 + v
	case v < 100:
		year = 1900 + v
	}
	return time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.UTC), true, true
}

func digitsAt(s string, i, n int) (int, bool) {
	if i+n > len(s) {
		return 0, false
	}
	v := 0
	for _, c := range []byte(s[i : i+n]) {
		if c < '0' || c > '9' {
			return 0, false
		}
		v = v*10 + int(c-'0')
	}
	return v, true
}

func parseISO(s string) (time.Time, bool) {
	fail := time.Time{}
	i, year, month, day := 0, 0, 1, 1
	var ok bool
	if len(s) > 0 && (s[0] == '+' || s[0] == '-') {
		if year, ok = digitsAt(s, 1, 6); !ok || (s[0] == '-' && year == 0) {
			return fail, false
		}
		if s[0] == '-' {
			year = -year
		}
		i = 7
	} else {
		if year, ok = digitsAt(s, 0, 4); !ok {
			return fail, false
		}
		i = 4
	}
	parts := 1
	if i < len(s) && s[i] == '-' {
		if month, ok = digitsAt(s, i+1, 2); !ok {
			return fail, false
		}
		i += 3
		parts++
		if i < len(s) && s[i] == '-' {
			if day, ok = digitsAt(s, i+1, 2); !ok {
				return fail, false
			}
			i += 3
			parts++
		}
	}
	// A day the month does not have rolls over: 2026-02-31 is 3 March.
	if month < 1 || month > 12 || day < 1 || day > 31 {
		return fail, false
	}
	if i == len(s) {
		return bounded(time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC))
	}
	spaced := s[i] == ' ' && parts == 3
	if s[i] != 'T' && s[i] != 't' && !spaced {
		return fail, false
	}
	hour, okH := digitsAt(s, i+1, 2)
	i += 3
	if !okH || i >= len(s) || s[i] != ':' {
		return fail, false
	}
	minute, okM := digitsAt(s, i+1, 2)
	i += 3
	if !okM {
		return fail, false
	}
	second, millis := 0, 0
	if i < len(s) && s[i] == ':' {
		if second, ok = digitsAt(s, i+1, 2); !ok {
			return fail, false
		}
		i += 3
		if i < len(s) && s[i] == '.' {
			j := i + 1
			for j < len(s) && s[j] >= '0' && s[j] <= '9' {
				j++
			}
			if j == i+1 {
				return fail, false
			}
			fraction, _ := strconv.ParseFloat("0."+s[i+1:j], 64)
			millis = int(math.Floor(fraction*1000 + 1e-9))
			i = j
		}
	}
	if hour > 24 || minute > 59 || second > 59 || (hour == 24 && (minute|second|millis) != 0) {
		return fail, false
	}
	offset := 0
	if i < len(s) {
		switch s[i] {
		case 'Z', 'z':
			i++
		case '+', '-':
			sign := 1
			if s[i] == '-' {
				sign = -1
			}
			oh, okO := digitsAt(s, i+1, 2)
			if !okO {
				return fail, false
			}
			i += 3
			om := 0
			if i < len(s) && s[i] == ':' {
				i++
			}
			if i < len(s) || !spaced {
				if om, ok = digitsAt(s, i, 2); !ok {
					return fail, false
				}
				i += 2
			}
			if oh > 23 || om > 59 {
				return fail, false
			}
			offset = sign * (oh*60 + om)
		}
	}
	if i != len(s) {
		return fail, false
	}
	t := time.Date(year, time.Month(month), day, hour, minute, second, millis*int(time.Millisecond), time.UTC)
	return bounded(t.Add(-time.Duration(offset) * time.Minute))
}

func bounded(t time.Time) (time.Time, bool) {
	return t, math.Abs(float64(t.UnixMilli())) <= maxDateMillis
}
