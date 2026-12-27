package analytics

import (
	"fmt"
	"math"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const minutesPerDay = 1440

// eatingDayBoundary is the minute at which one eating day ends and the next begins.
const eatingDayBoundary = 4 * 60

// localParts fails only for a zone nobody knows.
func localParts(ms float64, zone string) (date string, minutes int, err error) {
	at, err := intl.Zone(zone)
	if err != nil {
		return "", 0, err
	}
	t := js.FromMillis(ms).In(at)
	return fmt.Sprintf("%s-%02d-%02d", formatYear(t), int(t.Month()), t.Day()), t.Hour()*60 + t.Minute(), nil
}

// formatYear is Intl's numeric year: unpadded, counted backwards before year 1.
func formatYear(t time.Time) string {
	y := t.Year()
	if y <= 0 {
		y = 1 - y
	}
	return fmt.Sprint(y)
}

// LocalMinutesOfDay is localMinutesOfDay; false for a timestamp nobody can read.
func LocalMinutesOfDay(iso, zone string) (int, bool, error) {
	at, ok := js.ParseDate(iso)
	if !ok {
		return 0, false, nil
	}
	_, minutes, err := localParts(js.Millis(at), zone)
	return minutes, err == nil, err
}

type EatingDayPoint struct {
	Date         string `json:"date"`
	Minutes      int    `json:"minutes"`
	ClockMinutes int    `json:"clockMinutes"`
}

// EatingDayOf is eatingDayOf; false for a timestamp nobody can read.
func EatingDayOf(iso, zone string) (EatingDayPoint, bool, error) {
	at, ok := js.ParseDate(iso)
	if !ok {
		return EatingDayPoint{}, false, nil
	}
	ms := js.Millis(at)
	date, minutes, err := localParts(ms-eatingDayBoundary*60_000, zone)
	if err != nil {
		return EatingDayPoint{}, false, err
	}
	_, clockMinutes, err := localParts(ms, zone)
	return EatingDayPoint{date, minutes, clockMinutes}, err == nil, err
}

func circle(values []float64) (sumSin, sumCos, resultant float64) {
	for _, v := range values {
		angle := float64(2*math.Pi*v) / minutesPerDay
		sumSin += js.Sin(angle)
		sumCos += js.Cos(angle)
	}
	length := math.Sqrt(float64(float64(sumSin*sumSin) + float64(sumCos*sumCos)))
	return sumSin, sumCos, length / float64(len(values))
}

// CircularMeanMinutes averages clock times as angles; false when there is no
// mean to speak of.
func CircularMeanMinutes(values []float64) (float64, bool) {
	if len(values) == 0 {
		return 0, false
	}
	sumSin, sumCos, resultant := circle(values)
	if resultant < 1e-12 {
		return 0, false
	}
	angle := js.Atan2(sumSin, sumCos)
	if angle < 0 {
		angle += 2 * math.Pi
	}
	minutes := float64(angle*minutesPerDay) / (2 * math.Pi)
	if minutes >= minutesPerDay {
		minutes -= minutesPerDay
	}
	return minutes, true
}

// CircularStdMinutes is circularStdMinutes.
func CircularStdMinutes(values []float64) float64 {
	if len(values) <= 1 {
		return 0
	}
	_, _, resultant := circle(values)
	switch {
	case resultant >= 1-float64(1e-12):
		return 0
	case resultant <= 1e-12:
		return minutesPerDay / 2
	}
	radians := math.Sqrt(float64(-2 * js.Log(resultant)))
	return min(minutesPerDay/2, float64(radians*minutesPerDay)/(2*math.Pi))
}
