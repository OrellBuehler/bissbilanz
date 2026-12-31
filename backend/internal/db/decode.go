package db

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	oidInt8        = 20
	oidInt2        = 21
	oidInt4        = 23
	oidOID         = 26
	oidJSON        = 114
	oidFloat4      = 700
	oidFloat8      = 701
	oidTimestamptz = 1184
	oidNumeric     = 1700
	oidJSONB       = 3802
)

// elementOIDs maps the array types postgres.js parses into arrays. The arrays of
// date, time, timestamp and numeric stay text there.
var elementOIDs = map[uint32]uint32{
	199: oidJSON, 1000: oidBool, 1002: 18, 1003: 19, 1005: oidInt2, 1007: oidInt4, 1009: 25, 1014: 1042,
	1015: 1043, 1016: oidInt8, 1021: oidFloat4, 1022: oidFloat8, 1028: oidOID, 2951: 2950, 3807: oidJSONB,
}

var errInvalidDate = errors.New("db: Invalid Date")

// parseTimestamp is new Date(text) as Bun reads PostgreSQL's text form of a
// timestamp, including its readings of years below 100: 0032-0099 and 0000 get a
// century added, 0001-0012 is read as month-day-year and 0013-0031 is invalid.
func parseTimestamp(s string) (time.Time, bool) {
	digits := strings.IndexByte(s, '-')
	if digits < 4 || len(s) < digits+6 {
		return js.ParseDate(s)
	}
	year, err := strconv.Atoi(s[:digits])
	if err != nil {
		return time.Time{}, false
	}
	month, day, rest := s[digits+1:digits+3], s[digits+4:digits+6], s[digits+6:]
	century := func(y int) int {
		if y < 50 {
			return 2000 + y
		}
		return 1900 + y
	}
	switch {
	case year >= 10000:
		return js.ParseDate(fmt.Sprintf("+%06d-%s-%s%s", year, month, day, rest))
	case year >= 100:
		return js.ParseDate(s)
	case year == 0 || year >= 32:
		return js.ParseDate(fmt.Sprintf("%04d-%s-%s%s", century(year), month, day, rest))
	case year <= 12:
		last, err := strconv.Atoi(day)
		if err != nil {
			return time.Time{}, false
		}
		return js.ParseDate(fmt.Sprintf("%04d-%02d-%s%s", century(last), year, month, rest))
	}
	return time.Time{}, false
}

// parseArray reads a one- or multi-dimensional array literal. An unquoted NULL
// stays the string "NULL", as in postgres.js.
func parseArray(s string, element func(string) any) []any {
	if i := strings.IndexByte(s, '{'); i >= 0 {
		s = s[i:]
	}
	out, _ := parseArrayAt(s, 1, element)
	return out
}

func parseArrayAt(s string, i int, element func(string) any) ([]any, int) {
	out := []any{}
	for i < len(s) {
		switch s[i] {
		case '}':
			return out, i + 1
		case ',':
			i++
		case '{':
			inner, next := parseArrayAt(s, i+1, element)
			out, i = append(out, inner), next
		case '"':
			var b strings.Builder
			for i++; i < len(s) && s[i] != '"'; i++ {
				if s[i] == '\\' && i+1 < len(s) {
					i++
				}
				b.WriteByte(s[i])
			}
			out, i = append(out, element(b.String())), i+1
		default:
			end := i
			for end < len(s) && s[end] != ',' && s[end] != '}' {
				end++
			}
			out, i = append(out, element(s[i:end])), end
		}
	}
	return out, i
}

func parseJSON(s string, column bool) (any, error) {
	v, err := js.Parse([]byte(s))
	if err != nil {
		return nil, err
	}
	// Drizzle parses a jsonb column a second time when it holds a string.
	if str, ok := v.(string); ok && column {
		if again, err := js.Parse([]byte(str)); err == nil {
			return again, nil
		}
	}
	return v, nil
}

// dynamic is the value of a column in the dynamic model. A column taken straight
// from a table is decoded as Drizzle does, an expression as postgres.js does.
func dynamic(raw []byte, fd pgconn.FieldDescription) (any, error) {
	if raw == nil {
		return nil, nil
	}
	s := string(raw)
	column := fd.TableOID != 0
	switch fd.DataTypeOID {
	case oidInt2, oidInt4, oidOID, oidFloat4, oidFloat8:
		return strconv.ParseFloat(s, 64)
	case oidBool:
		return s == "t", nil
	case oidJSON, oidJSONB:
		return parseJSON(s, column)
	case oidInt8, oidNumeric:
		if column {
			return js.ParseNumber(s), nil
		}
	case oidTimestamptz:
		if column {
			if t, ok := parseTimestamp(s); ok {
				return t, nil
			}
			return nil, nil
		}
	}
	if elem, ok := elementOIDs[fd.DataTypeOID]; ok {
		var failed error
		out := parseArray(s, func(item string) any {
			switch elem {
			case oidInt2, oidInt4, oidOID, oidFloat4, oidFloat8:
				return js.ParseNumber(item)
			case oidBool:
				return item == "t"
			case oidJSON, oidJSONB:
				v, err := parseJSON(item, false)
				if err != nil {
					failed = err
				}
				return v
			}
			return item
		})
		return out, failed
	}
	return s, nil
}
