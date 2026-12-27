package day

import (
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type FastingProtocol struct {
	ID          string   `json:"id"`
	Label       string   `json:"label"`
	TargetHours *float64 `json:"targetHours"`
}

func hours(h float64) *float64 { return &h }

var FastingProtocols = []FastingProtocol{
	{"16:8", "16:8", hours(16)},
	{"18:6", "18:6", hours(18)},
	{"20:4", "20:4", hours(20)},
	{"24h", "24 h", hours(24)},
	{"custom", "Custom", nil},
}

const (
	MinTargetHours = 1
	MaxTargetHours = 168
	CustomHoursMin = 1
	CustomHoursMax = 48
)

var RunningTargetOptions = []float64{14, 16, 18, 20, 24, 36}

func ProtocolForHours(h float64) string {
	for _, p := range FastingProtocols {
		if p.TargetHours != nil && *p.TargetHours == h {
			return p.ID
		}
	}
	return "custom"
}

func ClampTargetHours(h float64) float64 {
	return math.Min(MaxTargetHours, math.Max(MinTargetHours, js.Round(h)))
}

// ClampStart keeps a start from lying in the future.
func ClampStart(startedAtMs, nowMs float64) float64 { return math.Min(startedAtMs, nowMs) }

type Progress struct {
	ElapsedMs   float64 `json:"elapsedMs"`
	RemainingMs float64 `json:"remainingMs"`
	Progress    float64 `json:"progress"`
	Reached     bool    `json:"reached"`
}

func FastProgress(startedAtMs, nowMs, targetHours float64) Progress {
	target := math.Max(targetHours*3_600_000, 60_000)
	elapsed := math.Max(0, nowMs-startedAtMs)
	return Progress{
		ElapsedMs:   elapsed,
		RemainingMs: math.Max(0, targetHours*3_600_000-elapsed),
		Progress:    math.Min(1, elapsed/target),
		Reached:     elapsed >= targetHours*3_600_000,
	}
}

// FormatDuration writes "16h 20m".
func FormatDuration(ms float64) string {
	total := math.Max(0, js.Round(ms/60_000))
	return fmt.Sprintf("%.0fh %02.0fm", math.Floor(total/60), math.Mod(total, 60))
}

// FormatClock writes "16:20:05".
func FormatClock(ms float64) string {
	total := math.Max(0, math.Floor(ms/1000))
	return fmt.Sprintf("%.0f:%02.0f:%02.0f",
		math.Floor(total/3600), math.Floor(math.Mod(total, 3600)/60), math.Mod(total, 60))
}

// ToDateTimeInput is the value of a datetime-local input, in UTC as the server is.
func ToDateTimeInput(ms float64) string {
	d := js.FromMillis(ms).UTC()
	return fmt.Sprintf("%d-%02d-%02dT%02d:%02d", d.Year(), int(d.Month()), d.Day(), d.Hour(), d.Minute())
}

func FromDateTimeInput(value string) *float64 {
	t, ok := js.ParseDate(value)
	if !ok {
		return nil
	}
	return hours(js.Millis(t))
}

// parsed is Date.parse, NaN for an unreadable text.
func parsed(value string) float64 {
	t, ok := js.ParseDate(value)
	if !ok {
		return math.NaN()
	}
	return js.Millis(t)
}

func DurationMinutes(startedAt, endedAt string) float64 {
	return math.Max(0, js.Round((parsed(endedAt)-parsed(startedAt))/60_000))
}

type CompletedFast struct {
	ID          string  `json:"id"`
	StartedAt   string  `json:"startedAt"`
	EndedAt     string  `json:"endedAt"`
	TargetHours float64 `json:"targetHours"`
}

func FastReachedTarget(f CompletedFast) bool {
	return parsed(f.EndedAt)-parsed(f.StartedAt) >= f.TargetHours*3_600_000
}

// LocalDateOf is the calendar day an instant falls on in a zone.
func LocalDateOf(t time.Time, zone string) (string, error) {
	location, err := intl.Zone(zone)
	if err != nil {
		return "", err
	}
	at := t.In(location)
	year := at.Year()
	if year <= 0 {
		year = 1 - year
	}
	return fmt.Sprintf("%d-%02d-%02d", year, int(at.Month()), at.Day()), nil
}

// FastLocalDates are the days a fast touches, from its start through its end.
func FastLocalDates(f CompletedFast, zone string) ([]string, error) {
	start, startOK := js.ParseDate(f.StartedAt)
	end, endOK := js.ParseDate(f.EndedAt)
	dates := []string{}
	if !startOK || !endOK || end.Before(start) {
		return dates, nil
	}
	endDate, err := LocalDateOf(end, zone)
	if err != nil {
		return nil, err
	}
	for day := range 401 {
		date, err := LocalDateOf(start.Add(time.Duration(day)*24*time.Hour), zone)
		if err != nil {
			return nil, err
		}
		if len(dates) == 0 || dates[len(dates)-1] != date {
			dates = append(dates, date)
		}
		if js.Compare(date, endDate) >= 0 {
			break
		}
	}
	return dates, nil
}

func FastOverlapsDate(f CompletedFast, date, zone string) (bool, error) {
	dates, err := FastLocalDates(f, zone)
	return slices.Contains(dates, date), err
}

func FastsOnDate(fasts []CompletedFast, date, zone string) ([]CompletedFast, error) {
	out := []CompletedFast{}
	for _, f := range fasts {
		on, err := FastOverlapsDate(f, date, zone)
		if err != nil {
			return nil, err
		}
		if on {
			out = append(out, f)
		}
	}
	return out, nil
}

type FastingSummary struct {
	ThisWeek       int     `json:"thisWeek"`
	AverageMinutes float64 `json:"averageMinutes"`
	LongestMinutes float64 `json:"longestMinutes"`
	Total          int     `json:"total"`
}

// SummarizeFasts counts as this week what ended within the last 7×24 hours.
func SummarizeFasts(fasts []CompletedFast, nowMs float64) FastingSummary {
	if len(fasts) == 0 {
		return FastingSummary{}
	}
	weekStart := nowMs - 7*86_400_000
	var total, longest float64
	thisWeek := 0
	for _, f := range fasts {
		minutes := DurationMinutes(f.StartedAt, f.EndedAt)
		total += minutes
		if minutes > longest {
			longest = minutes
		}
		if ended := parsed(f.EndedAt); ended >= weekStart && ended <= nowMs {
			thisWeek++
		}
	}
	return FastingSummary{thisWeek, js.Round(total / float64(len(fasts))), longest, len(fasts)}
}
