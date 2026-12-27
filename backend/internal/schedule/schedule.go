// Package schedule is src/lib/utils/supplement-schedule.ts.
package schedule

import (
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const (
	Daily   = "daily"
	Weekly  = "weekly"
	Monthly = "monthly"

	MaxLength = 120
	LastDay   = -1
	Horizon   = 400
)

var MaxInterval = map[string]int{Daily: 365, Weekly: 52, Monthly: 12}

var byday = []string{"SU", "MO", "TU", "WE", "TH", "FR", "SA"}

var freqs = map[string]string{"DAILY": Daily, "WEEKLY": Weekly, "MONTHLY": Monthly}

type Rule struct {
	Freq      string
	Interval  int
	Weekdays  []int
	MonthDays []int
}

// Legacy is the scheduleType and scheduleDays pair; nil days are null.
type Legacy struct {
	ScheduleType string
	ScheduleDays []int
}

type Supplement struct {
	ScheduleRule      *string
	ScheduleType      string
	ScheduleDays      []int
	ScheduleStartDate *string
}

func mondayFirst(days []int) []int {
	sort.SliceStable(days, func(i, j int) bool { return (days[i]+6)%7 < (days[j]+6)%7 })
	return days
}

func monthDayOrder(days []int) []int {
	rank := func(d int) int {
		if d == LastDay {
			return 32
		}
		return d
	}
	sort.SliceStable(days, func(i, j int) bool { return rank(days[i]) < rank(days[j]) })
	return days
}

func unique(days []int) []int {
	out := make([]int, 0, len(days))
	for _, d := range days {
		if !slices.Contains(out, d) {
			out = append(out, d)
		}
	}
	return out
}

func wholeNumber(text string) (int, bool) {
	digits := strings.TrimPrefix(text, "-")
	if len(digits) < 1 || len(digits) > 4 || strings.TrimLeft(digits, "0123456789") != "" {
		return 0, false
	}
	n, err := strconv.Atoi(text)
	return n, err == nil
}

// Parse is parseScheduleRule; false for anything it returns null for.
func Parse(text string) (Rule, bool) {
	var none Rule
	if js.Len(text) > MaxLength {
		return none, false
	}
	body := strings.TrimPrefix(js.ToUpper(js.Trim(text)), "RRULE:")
	if body == "" {
		return none, false
	}
	parts := map[string]string{}
	for _, part := range strings.Split(body, ";") {
		at := strings.Index(part, "=")
		if at <= 0 {
			return none, false
		}
		key, value := js.Trim(part[:at]), js.Trim(part[at+1:])
		if _, seen := parts[key]; value == "" || seen {
			return none, false
		}
		parts[key] = value
	}
	take := func(key string) (string, bool) {
		v, ok := parts[key]
		delete(parts, key)
		return v, ok
	}

	name, _ := take("FREQ")
	rule := Rule{Freq: freqs[name], Interval: 1, Weekdays: []int{}, MonthDays: []int{}}
	if rule.Freq == "" {
		return none, false
	}
	if v, ok := take("INTERVAL"); ok {
		n, ok := wholeNumber(v)
		if !ok || n < 1 || n > MaxInterval[rule.Freq] {
			return none, false
		}
		rule.Interval = n
	}
	if v, ok := take("BYDAY"); ok {
		if rule.Freq != Weekly {
			return none, false
		}
		for _, d := range strings.Split(v, ",") {
			i := slices.Index(byday, js.Trim(d))
			if i < 0 {
				return none, false
			}
			rule.Weekdays = append(rule.Weekdays, i)
		}
		rule.Weekdays = mondayFirst(unique(rule.Weekdays))
	}
	if v, ok := take("BYMONTHDAY"); ok {
		if rule.Freq != Monthly {
			return none, false
		}
		for _, d := range strings.Split(v, ",") {
			n, ok := wholeNumber(js.Trim(d))
			if !ok || !(n == LastDay || (n >= 1 && n <= 31)) {
				return none, false
			}
			rule.MonthDays = append(rule.MonthDays, n)
		}
		rule.MonthDays = monthDayOrder(unique(rule.MonthDays))
	}
	if len(parts) > 0 || (rule.Freq == Weekly && len(rule.Weekdays) == 0) ||
		(rule.Freq == Monthly && len(rule.MonthDays) == 0) {
		return none, false
	}
	return rule, true
}

func join(days []int, name func(int) string) string {
	out := make([]string, len(days))
	for i, d := range days {
		out[i] = name(d)
	}
	return strings.Join(out, ",")
}

// Format is formatScheduleRule.
func Format(rule Rule) string {
	parts := []string{"FREQ=" + strings.ToUpper(rule.Freq)}
	if rule.Interval > 1 {
		parts = append(parts, "INTERVAL="+strconv.Itoa(rule.Interval))
	}
	switch rule.Freq {
	case Weekly:
		days := mondayFirst(append([]int{}, rule.Weekdays...))
		parts = append(parts, "BYDAY="+join(days, func(d int) string {
			if d < 0 || d >= len(byday) {
				return ""
			}
			return byday[d]
		}))
	case Monthly:
		days := monthDayOrder(append([]int{}, rule.MonthDays...))
		parts = append(parts, "BYMONTHDAY="+join(days, strconv.Itoa))
	}
	return strings.Join(parts, ";")
}

// Normalize is normalizeScheduleRule.
func Normalize(text string) (string, bool) {
	rule, ok := Parse(text)
	if !ok {
		return "", false
	}
	return Format(rule), true
}

// FromLegacy is scheduleRuleFromLegacy.
func FromLegacy(scheduleType string, scheduleDays []int) (Rule, bool) {
	rule := Rule{Freq: Daily, Interval: 1, Weekdays: []int{}, MonthDays: []int{}}
	switch scheduleType {
	case "daily":
		return rule, true
	case "every_other_day":
		rule.Interval = 2
		return rule, true
	case "weekly", "specific_days":
		days := []int{}
		for _, d := range unique(scheduleDays) {
			if d >= 0 && d <= 6 {
				days = append(days, d)
			}
		}
		if len(days) == 0 {
			return Rule{}, false
		}
		rule.Freq, rule.Weekdays = Weekly, mondayFirst(days)
		return rule, true
	}
	return Rule{}, false
}

// ToLegacy is legacyScheduleFromRule.
func ToLegacy(rule Rule) Legacy {
	if rule.Freq == Weekly {
		days := append([]int{}, rule.Weekdays...)
		sort.Ints(days)
		return Legacy{ScheduleType: "specific_days", ScheduleDays: days}
	}
	if rule.Freq == Daily && rule.Interval == 2 {
		return Legacy{ScheduleType: "every_other_day"}
	}
	return Legacy{ScheduleType: "daily"}
}

// Of is supplementScheduleRule.
func Of(s Supplement) (Rule, bool) {
	if s.ScheduleRule != nil {
		if rule, ok := Parse(*s.ScheduleRule); ok {
			return rule, true
		}
	}
	return FromLegacy(s.ScheduleType, s.ScheduleDays)
}

// Resolved is resolvedScheduleRule.
func Resolved(s Supplement) (string, bool) {
	rule, ok := Of(s)
	if !ok {
		return "", false
	}
	return Format(rule), true
}

type day struct{ year, month, day, epochDay int }

// utc is Date.UTC, which reads the years 0 to 99 as 1900 to 1999.
func utc(year, month, dayOfMonth int) time.Time {
	if year >= 0 && year <= 99 {
		year += 1900
	}
	return time.Date(year, time.Month(month), dayOfMonth, 0, 0, 0, 0, time.UTC)
}

func parseDay(text string) (day, bool) {
	if len(text) != 10 || text[4] != '-' || text[7] != '-' {
		return day{}, false
	}
	for _, i := range []int{0, 1, 2, 3, 5, 6, 8, 9} {
		if text[i] < '0' || text[i] > '9' {
			return day{}, false
		}
	}
	year, _ := strconv.Atoi(text[:4])
	month, _ := strconv.Atoi(text[5:7])
	dom, _ := strconv.Atoi(text[8:])
	date := utc(year, month, dom)
	if int(date.Month()) != month || date.Day() != dom {
		return day{}, false
	}
	return day{year, month, dom, int(math.Floor(float64(date.Unix()) / 86400))}, true
}

func floorMod(value, modulus int) int { return ((value % modulus) + modulus) % modulus }

func weekIndex(epochDay int) int { return int(math.Floor(float64(epochDay+3) / 7)) }

func daysInMonth(year, month int) int { return utc(year, month+1, 0).Day() }

// IsDue is isScheduleDue. A nil start date is null.
func IsDue(rule Rule, startDate *string, on string) bool {
	d, ok := parseDay(on)
	if !ok {
		return false
	}
	var start day
	hasStart := false
	if startDate != nil {
		start, hasStart = parseDay(*startDate)
	}
	inCycle := func(elapsed func(from day) int) bool {
		return rule.Interval == 1 || !hasStart || floorMod(elapsed(start), rule.Interval) == 0
	}
	switch rule.Freq {
	case Daily:
		return inCycle(func(from day) int { return d.epochDay - from.epochDay })
	case Weekly:
		return slices.Contains(rule.Weekdays, floorMod(d.epochDay+4, 7)) &&
			inCycle(func(from day) int { return weekIndex(d.epochDay) - weekIndex(from.epochDay) })
	case Monthly:
		last := d.day == daysInMonth(d.year, d.month)
		return (slices.Contains(rule.MonthDays, d.day) || (last && slices.Contains(rule.MonthDays, LastDay))) &&
			inCycle(func(from day) int { return d.year*12 + d.month - (from.year*12 + from.month) })
	}
	return false
}

// IsScheduledOn is isSupplementScheduledOn.
func IsScheduledOn(s Supplement, on string) bool {
	rule, ok := Of(s)
	return ok && IsDue(rule, s.ScheduleStartDate, on)
}

// NextDay is nextScheduleDay.
func NextDay(rule Rule, startDate *string, from string) (string, bool) {
	first, ok := parseDay(from)
	if !ok {
		return "", false
	}
	for offset := 0; offset <= Horizon; offset++ {
		candidate := js.ISOString(time.Unix(int64(first.epochDay+offset)*86400, 0).UTC())[:10]
		if IsDue(rule, startDate, candidate) {
			return candidate, true
		}
	}
	return "", false
}
