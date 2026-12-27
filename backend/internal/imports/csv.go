// Package imports is $lib/import: reading the CSV files of other apps.
package imports

import (
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type Issue struct {
	Row     int    `json:"row"`
	Message string `json:"message"`
}

type WeightRow struct {
	EntryDate string  `json:"entryDate"`
	WeightKg  float64 `json:"weightKg"`
	Notes     *string `json:"notes"`
}

type SleepRow struct {
	EntryDate       string  `json:"entryDate"`
	DurationMinutes float64 `json:"durationMinutes"`
	Quality         float64 `json:"quality"`
	Bedtime         *string `json:"bedtime"`
	WakeTime        *string `json:"wakeTime"`
	Notes           *string `json:"notes"`
}

type Result[T any] struct {
	Rows   []T     `json:"rows"`
	Issues []Issue `json:"issues"`
}

const DefaultSleepQuality = 7

func detectDelimiter(text string) rune {
	first, _, found := strings.Cut(text, "\n")
	if found {
		first = strings.TrimSuffix(first, "\r")
	}
	best, bestCount := ',', -1
	for _, delimiter := range []rune{',', ';', '\t'} {
		if count := strings.Count(first, string(delimiter)); count > bestCount {
			best, bestCount = delimiter, count
		}
	}
	return best
}

// ParseRows is parseCsvRows: quoted fields, doubled quotes, line breaks inside
// quotes.
func ParseRows(input string) [][]string {
	text := []rune(strings.TrimPrefix(input, "\ufeff"))
	delimiter := detectDelimiter(string(text))
	rows := [][]string{}
	var row []string
	var field strings.Builder
	quoted, hadField := false, false
	endField := func() {
		row = append(row, js.Trim(field.String()))
		field.Reset()
		hadField = false
	}
	endRow := func() {
		endField()
		if slices.ContainsFunc(row, func(cell string) bool { return cell != "" }) {
			rows = append(rows, row)
		}
		row = nil
	}
	for i := 0; i < len(text); i++ {
		char := text[i]
		if quoted {
			switch {
			case char != '"':
				field.WriteRune(char)
			case i+1 < len(text) && text[i+1] == '"':
				field.WriteByte('"')
				i++
			default:
				quoted = false
			}
			continue
		}
		switch {
		case char == '"' && !hadField:
			quoted, hadField = true, true
		case char == delimiter:
			endField()
		case char == '\n':
			endRow()
		case char == '\r':
		default:
			field.WriteRune(char)
			hadField = true
		}
	}
	if field.Len() > 0 || len(row) > 0 {
		endRow()
	}
	return rows
}

func normalizeHeader(header string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 0x300 && r <= 0x36f) || js.IsSpace(r) || r == '_' || r == '-' || r == '.' {
			return -1
		}
		return r
	}, norm.NFD.String(js.ToLower(header)))
}

func headerIndex(headers []string, aliases ...string) int {
	normalized := make([]string, len(headers))
	for i, h := range headers {
		normalized[i] = normalizeHeader(h)
	}
	for _, alias := range aliases {
		if i := slices.Index(normalized, alias); i >= 0 {
			return i
		}
	}
	return -1
}

var (
	isoDay    = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`)
	localDay  = regexp.MustCompile(`^([0-9]{1,2})[./]([0-9]{1,2})[./]([0-9]{4})$`)
	timeOfDay = regexp.MustCompile(`^([0-9]{1,2}):([0-9]{2})(?::[0-9]{2})?$`)
)

// IsCalendarDate is isCalendarDate. Date.UTC takes a year below 100 as one of
// the 20th century, so no such day exists.
func IsCalendarDate(value string) bool {
	if !isoDay.MatchString(value) {
		return false
	}
	t, ok := js.ParseDate(value)
	// ParseDate rolls 31 February over into March, so the day has to survive.
	return ok && t.Year() >= 100 && js.ISOString(t)[:10] == value
}

// ParseDay is parseDate, the day written as ISO or dd.mm.yyyy.
func ParseDay(value string) (string, bool) {
	trimmed := js.Trim(value)
	if isoDay.MatchString(trimmed) {
		return trimmed, IsCalendarDate(trimmed)
	}
	m := localDay.FindStringSubmatch(trimmed)
	if m == nil {
		return "", false
	}
	pad := func(s string) string { return strings.Repeat("0", 2-len(s)) + s }
	iso := m[3] + "-" + pad(m[2]) + "-" + pad(m[1])
	return iso, IsCalendarDate(iso)
}

// ParseNumber is parseNumber, with a decimal point or comma.
func ParseNumber(value string) (float64, bool) {
	trimmed := strings.Map(func(r rune) rune {
		if js.IsSpace(r) {
			return -1
		}
		return r
	}, value)
	if trimmed == "" {
		return 0, false
	}
	if strings.Contains(trimmed, ".") {
		trimmed = strings.ReplaceAll(trimmed, ",", "")
	} else {
		trimmed = strings.Replace(trimmed, ",", ".", 1)
	}
	parsed := js.ParseNumber(trimmed)
	return parsed, !math.IsNaN(parsed) && !math.IsInf(parsed, 0)
}

// ParseTimeCell is parseTimeCell: a wall clock time or an instant.
func ParseTimeCell(value string) (string, bool) {
	trimmed := js.Trim(value)
	if trimmed == "" {
		return "", false
	}
	if m := timeOfDay.FindStringSubmatch(trimmed); m != nil {
		hours, minutes := atoi(m[1]), atoi(m[2])
		if hours > 23 || minutes > 59 {
			return "", false
		}
		return pad2(hours) + ":" + pad2(minutes), true
	}
	at, ok := parseCellDate(trimmed)
	if !ok {
		return "", false
	}
	return js.ISOString(at), true
}

func pad2(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

// IsInstant tells an instant from a wall clock time.
func IsInstant(value string) bool { return strings.Contains(value, "T") }

func timeToMinutes(value string) (float64, bool) {
	m := timeOfDay.FindStringSubmatch(value)
	if m == nil {
		return 0, false
	}
	return float64(atoi(m[1])*60 + atoi(m[2])), true
}

// ParseDuration is parseDuration in minutes: "7:30", hours, or with asMinutes
// minutes.
func ParseDuration(value string, asMinutes bool) (float64, bool) {
	trimmed := js.Trim(value)
	if trimmed == "" {
		return 0, false
	}
	if clock, ok := timeToMinutes(trimmed); ok {
		return clock, true
	}
	parsed, ok := ParseNumber(trimmed)
	if !ok {
		return 0, false
	}
	if !asMinutes {
		parsed = float64(parsed * 60)
	}
	return js.Round(parsed), true
}

// DurationBetween is durationBetween; wall clock times roll over to the next day.
func DurationBetween(bedtime, wakeTime string) (float64, bool) {
	if IsInstant(bedtime) != IsInstant(wakeTime) {
		return 0, false
	}
	if IsInstant(bedtime) {
		start, okStart := js.ParseDate(bedtime)
		end, okEnd := js.ParseDate(wakeTime)
		diff := js.Millis(end) - js.Millis(start)
		if !okStart || !okEnd || diff <= 0 {
			return 0, false
		}
		return js.Round(diff / 60_000), true
	}
	start, okStart := timeToMinutes(bedtime)
	end, okEnd := timeToMinutes(wakeTime)
	if !okStart || !okEnd {
		return 0, false
	}
	if end > start {
		return end - start, true
	}
	return end + 1440 - start, true
}

func cell(cells []string, index int) string {
	if index < 0 || index >= len(cells) {
		return ""
	}
	return cells[index]
}

func notesOf(cells []string, index int) *string {
	value := js.Trim(cell(cells, index))
	if value == "" {
		return nil
	}
	value = js.Slice(value, 0, 2000)
	return &value
}

func failed[T any](row int, message string) Result[T] {
	return Result[T]{[]T{}, []Issue{{row, message}}}
}

var (
	dateHeaders  = []string{"date", "datum", "day", "entrydate"}
	notesHeaders = []string{"notes", "note", "notiz", "notizen", "comment"}
)

// ParseWeightCSV is parseWeightCsv.
func ParseWeightCSV(text string) Result[WeightRow] {
	table := ParseRows(text)
	if len(table) == 0 {
		return failed[WeightRow](0, "The file is empty")
	}
	headers, body := table[0], table[1:]
	dateIndex := headerIndex(headers, dateHeaders...)
	weightIndex := headerIndex(headers, "weightkg", "weight", "kg", "gewicht", "gewichtkg")
	notesIndex := headerIndex(headers, notesHeaders...)
	if dateIndex == -1 || weightIndex == -1 {
		return failed[WeightRow](1, "Missing required columns: date and weight (kg)")
	}
	out := Result[WeightRow]{[]WeightRow{}, []Issue{}}
	seen := map[string]bool{}
	for i, cells := range body {
		issue := func(message string) { out.Issues = append(out.Issues, Issue{i + 2, message}) }
		date, ok := ParseDay(cell(cells, dateIndex))
		if !ok {
			issue(`Invalid date "` + cell(cells, dateIndex) + `"`)
			continue
		}
		weight, ok := ParseNumber(cell(cells, weightIndex))
		if !ok || weight <= 0 || weight > 500 {
			issue(`Invalid weight "` + cell(cells, weightIndex) + `"`)
			continue
		}
		if seen[date] {
			issue("Duplicate date " + date + " in the file")
			continue
		}
		seen[date] = true
		out.Rows = append(out.Rows, WeightRow{date, weight, notesOf(cells, notesIndex)})
	}
	return out
}

// ParseSleepCSV is parseSleepCsv.
func ParseSleepCSV(text string) Result[SleepRow] {
	table := ParseRows(text)
	if len(table) == 0 {
		return failed[SleepRow](0, "The file is empty")
	}
	headers, body := table[0], table[1:]
	dateIndex := headerIndex(headers, dateHeaders...)
	minutesIndex := headerIndex(headers, "durationminutes", "minutes", "dauerminuten")
	durationIndex := headerIndex(headers, "duration", "dauer", "hours", "stunden")
	bedtimeIndex := headerIndex(headers, "bedtime", "sleepstart", "start", "zubettzeit")
	wakeIndex := headerIndex(headers, "waketime", "wakeup", "wakeuptime", "end", "aufstehzeit")
	qualityIndex := headerIndex(headers, "quality", "qualitat", "bewertung")
	notesIndex := headerIndex(headers, notesHeaders...)
	if dateIndex == -1 {
		return failed[SleepRow](1, "Missing required column: date")
	}
	if minutesIndex == -1 && durationIndex == -1 && (bedtimeIndex == -1 || wakeIndex == -1) {
		return failed[SleepRow](1, "Missing required columns: duration, or both bedtime and wake time")
	}
	out := Result[SleepRow]{[]SleepRow{}, []Issue{}}
	seen := map[string]bool{}
	for i, cells := range body {
		issue := func(message string) { out.Issues = append(out.Issues, Issue{i + 2, message}) }
		date, ok := ParseDay(cell(cells, dateIndex))
		if !ok {
			issue(`Invalid date "` + cell(cells, dateIndex) + `"`)
			continue
		}
		bedtimeCell, wakeCell := cell(cells, bedtimeIndex), cell(cells, wakeIndex)
		bedtime, hasBedtime := ParseTimeCell(bedtimeCell)
		wakeTime, hasWake := ParseTimeCell(wakeCell)
		if js.Trim(bedtimeCell) != "" && !hasBedtime {
			issue(`Invalid bedtime "` + bedtimeCell + `"`)
			continue
		}
		if js.Trim(wakeCell) != "" && !hasWake {
			issue(`Invalid wake time "` + wakeCell + `"`)
			continue
		}
		var duration float64
		found := false
		if minutesIndex != -1 {
			duration, found = ParseDuration(cell(cells, minutesIndex), true)
		}
		if !found && durationIndex != -1 {
			duration, found = ParseDuration(cell(cells, durationIndex), false)
		}
		if !found && hasBedtime && hasWake {
			duration, found = DurationBetween(bedtime, wakeTime)
		}
		if !found || duration <= 0 || duration > 1440 {
			issue("Missing or invalid sleep duration")
			continue
		}
		quality := float64(DefaultSleepQuality)
		if raw := js.Trim(cell(cells, qualityIndex)); raw != "" {
			parsed, ok := ParseNumber(raw)
			if !ok || parsed < 1 || parsed > 10 {
				issue(`Invalid quality "` + raw + `" (expected 1-10)`)
				continue
			}
			quality = parsed
		}
		if seen[date] {
			issue("Duplicate date " + date + " in the file")
			continue
		}
		seen[date] = true
		row := SleepRow{EntryDate: date, DurationMinutes: js.Round(duration), Quality: quality, Notes: notesOf(cells, notesIndex)}
		if hasBedtime {
			row.Bedtime = &bedtime
		}
		if hasWake {
			row.WakeTime = &wakeTime
		}
		out.Rows = append(out.Rows, row)
	}
	return out
}
