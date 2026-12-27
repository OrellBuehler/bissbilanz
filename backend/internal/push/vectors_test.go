package push

import (
	"encoding/hex"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "clock", func(args vectors.Args) (any, error) {
		var now time.Time
		var zone string
		args.Into(&now, &zone)
		clock, err := localClock(now, zone)
		if err != nil {
			return nil, err
		}
		return []string{clock.date, clock.time, js.ISOString(clock.minuteStart)}, nil
	})
	vectors.Replay(t, "due", func(args vectors.Args) (any, error) {
		var call struct {
			Now         time.Time
			TimeZone    string
			Supplements []struct {
				ID, Name          string
				ReminderTimes     *[]string
				ScheduleRule      *string
				ScheduleType      string
				ScheduleDays      *[]int
				ScheduleStartDate *string
				LastRemindedAt    *time.Time
			}
			LoggedSupplementIds []string
		}
		args.Into(&call)
		var all []reminderSupplement
		for _, s := range call.Supplements {
			all = append(all, reminderSupplement{s.ID, s.Name, s.ReminderTimes, s.ScheduleRule, s.ScheduleType,
				s.ScheduleDays, s.ScheduleStartDate, s.LastRemindedAt})
		}
		due, err := dueReminders(call.Now, call.TimeZone, all, call.LoggedSupplementIds)
		ids := []string{}
		for _, s := range due {
			ids = append(ids, s.ID)
		}
		return ids, err
	})
	vectors.Replay(t, "general", func(args vectors.Args) (any, error) {
		var call struct {
			Now       time.Time
			TimeZone  string
			Reminders []struct {
				ID, Kind, Time string
				Weekdays       []int
				Enabled        bool
				LastRemindedAt *time.Time
			}
			LoggedReminderIds []string
		}
		args.Into(&call)
		var all []generalReminder
		for _, r := range call.Reminders {
			all = append(all, generalReminder{r.ID, r.Kind, nil, r.Time, r.Weekdays, r.Enabled, r.LastRemindedAt})
		}
		due, err := dueGeneralReminders(call.Now, call.TimeZone, all, call.LoggedReminderIds)
		ids := []string{}
		for _, r := range due {
			ids = append(ids, r.ID)
		}
		return ids, err
	})
	vectors.Replay(t, "payload", func(args vectors.Args) (any, error) {
		var due []struct{ ID, Name string }
		var locale string
		args.Into(&due, &locale)
		var all []claimed
		for _, s := range due {
			all = append(all, claimed{s.ID, s.Name})
		}
		return reminderPayload(all, locale), nil
	})
	vectors.Replay(t, "generalPayload", func(args vectors.Args) (any, error) {
		var r struct {
			ID, Kind string
			MealType *string
		}
		var locale string
		args.Into(&r, &locale)
		return generalPayload(claimedReminder{r.ID, r.Kind, r.MealType}, locale), nil
	})
	vectors.Replay(t, "decodeKey", func(args vectors.Args) (any, error) {
		var text string
		args.Into(&text)
		return hex.EncodeToString(decodeKey(text)), nil
	})
}
