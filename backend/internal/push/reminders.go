package push

import (
	"math"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/schedule"
)

type reminderSupplement struct {
	ID                string     `db:"id"`
	Name              string     `db:"name"`
	ReminderTimes     *[]string  `db:"reminder_times"`
	ScheduleRule      *string    `db:"schedule_rule"`
	ScheduleType      string     `db:"schedule_type"`
	ScheduleDays      *[]int     `db:"schedule_days"`
	ScheduleStartDate *string    `db:"schedule_start_date"`
	LastRemindedAt    *time.Time `db:"last_reminded_at"`
}

func (s reminderSupplement) at(clock string) bool {
	return s.ReminderTimes != nil && slices.Contains(*s.ReminderTimes, clock)
}

type generalReminder struct {
	ID             string     `db:"id"`
	Kind           string     `db:"kind"`
	MealType       *string    `db:"meal_type"`
	Time           string     `db:"time"`
	Weekdays       []int      `db:"weekdays"`
	Enabled        bool       `db:"enabled"`
	LastRemindedAt *time.Time `db:"last_reminded_at"`
}

type wallClock struct {
	// date and time are the day (YYYY-MM-DD) and the minute (HH:MM) in the zone.
	date, time string
	// minuteStart is where the minute began, the boundary for sending once.
	minuteStart time.Time
}

// localClock is the user's date and wall-clock minute of an instant. A minute
// skipped by daylight saving never occurs, a repeated one occurs twice.
func localClock(now time.Time, zone string) (wallClock, error) {
	location, err := intl.Zone(zone)
	if err != nil {
		return wallClock{}, err
	}
	local := now.In(location)
	return wallClock{
		date:        local.Format("2006-01-02"),
		time:        local.Format("15:04"),
		minuteStart: js.FromMillis(math.Floor(js.Millis(now)/60000) * 60000),
	}, nil
}

// sentAlready reports a reminder that went out in this local minute, also an
// hour ago where the clocks went back.
func sentAlready(last *time.Time, clock wallClock, zone string) (bool, error) {
	if last == nil {
		return false, nil
	}
	sent, err := localClock(*last, zone)
	if err != nil {
		return false, err
	}
	return sent.date == clock.date && sent.time == clock.time || !last.Before(clock.minuteStart), nil
}

// dueReminders are the supplements to remind of in this minute.
func dueReminders(now time.Time, zone string, supplements []reminderSupplement, logged []string) ([]reminderSupplement, error) {
	clock, err := localClock(now, zone)
	if err != nil {
		return nil, err
	}
	var due []reminderSupplement
	for _, s := range supplements {
		if !s.at(clock.time) || slices.Contains(logged, s.ID) {
			continue
		}
		sent, err := sentAlready(s.LastRemindedAt, clock, zone)
		if err != nil {
			return nil, err
		}
		var days []int
		if s.ScheduleDays != nil {
			days = *s.ScheduleDays
		}
		if !sent && schedule.IsScheduledOn(schedule.Supplement{
			ScheduleRule: s.ScheduleRule, ScheduleType: s.ScheduleType,
			ScheduleDays: days, ScheduleStartDate: s.ScheduleStartDate,
		}, clock.date) {
			due = append(due, s)
		}
	}
	return due, nil
}

// dueGeneralReminders is dueReminders for the weight, meal and sleep reminders.
func dueGeneralReminders(now time.Time, zone string, reminders []generalReminder, logged []string) ([]generalReminder, error) {
	clock, err := localClock(now, zone)
	if err != nil {
		return nil, err
	}
	weekday := dates.Weekday(clock.date)
	var due []generalReminder
	for _, r := range reminders {
		if !r.Enabled || r.Time != clock.time || !slices.Contains(r.Weekdays, weekday) || slices.Contains(logged, r.ID) {
			continue
		}
		sent, err := sentAlready(r.LastRemindedAt, clock, zone)
		if err != nil {
			return nil, err
		}
		if !sent {
			due = append(due, r)
		}
	}
	return due, nil
}
