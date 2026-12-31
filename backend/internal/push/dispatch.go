package push

import (
	"context"
	"log"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/supplements"
)

const supplementsURL = "/supplements"

var reminderURLs = map[string]string{"weight": "/weight", "sleep": "/sleep", "meal": "/home"}

type claimed struct {
	ID   string `db:"id"`
	Name string `db:"name"`
}

func reminderPayload(due []claimed, locale string) *js.Object {
	names, ids := make([]string, len(due)), make([]string, len(due))
	for i, s := range due {
		names[i], ids[i] = s.Name, s.ID
	}
	var title string
	if len(due) == 1 {
		title = messages.Text(locale, "push_reminder_title_one", "name", names[0])
	} else {
		title = messages.Text(locale, "push_reminder_title_many", "count", strconv.Itoa(len(due)))
	}
	return js.NewObject(
		"title", title,
		"body", messages.Text(locale, "push_reminder_body", "names", strings.Join(names, ", ")),
		"tag", "supplement-reminder",
		"url", supplementsURL,
		"supplementIds", ids,
		"actions", []any{js.NewObject("action", "log", "title", messages.Text(locale, "push_action_log"))},
		"loggedTitle", messages.Text(locale, "push_logged_title"),
	)
}

type claimedReminder struct {
	ID       string  `db:"id"`
	Kind     string  `db:"kind"`
	MealType *string `db:"meal_type"`
}

func generalPayload(r claimedReminder, locale string) *js.Object {
	var title, body string
	switch r.Kind {
	case "weight", "sleep":
		title = messages.Text(locale, "push_reminder_"+r.Kind+"_title")
		body = messages.Text(locale, "push_reminder_"+r.Kind+"_body")
	default:
		mealType := ""
		if r.MealType != nil {
			mealType = *r.MealType
		}
		title = messages.Text(locale, "push_reminder_meal_title", "mealType", mealType)
		body = messages.Text(locale, "push_reminder_meal_body", "mealType", mealType)
	}
	return js.NewObject("title", title, "body", body, "tag", "reminder-"+r.ID, "url", reminderURLs[r.Kind])
}

func userContext(ctx context.Context, userID string) (zone, locale string, err error) {
	stored, err := db.One[*string](ctx, app.DB(), db.F("select time_zone from user_preferences where user_id = ?", userID))
	if err != nil {
		return "", "", err
	}
	language, err := db.One[*string](ctx, app.DB(), db.F("select locale from users where id = ?", userID))
	if err != nil {
		return "", "", err
	}
	zone, locale = "UTC", "en"
	if stored != nil && *stored != nil {
		zone = **stored
	}
	if language != nil {
		locale = messages.Locale(*language)
	}
	return zone, locale, nil
}

// claim marks the due rows as reminded now and returns those nobody else took
// in this minute, so overlapping ticks and a restart send once.
func claim[T any](ctx context.Context, table string, ids []string, now, minuteStart time.Time, returning string) ([]T, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	return db.All[T](ctx, app.DB(), db.F("update ? set last_reminded_at = ? where (? and (last_reminded_at is null or last_reminded_at < ?)) returning ?",
		db.Raw(table), now, db.In(db.Raw("id"), ids), minuteStart, db.Raw(returning)))
}

type lazySubscriptions struct {
	userID string
	loaded bool
	list   []db.PushSubscriptionsRow
}

func (l *lazySubscriptions) get(ctx context.Context) ([]db.PushSubscriptionsRow, error) {
	if l.loaded {
		return l.list, nil
	}
	var err error
	l.list, err = list(ctx, l.userID)
	l.loaded = err == nil
	return l.list, err
}

func dispatchForUser(ctx context.Context, userID string, now time.Time) error {
	zone, locale, err := userContext(ctx, userID)
	if err != nil {
		return err
	}
	taken, err := db.All[reminderSupplement](ctx, app.DB(), db.F(`
		select id, name, reminder_times, schedule_rule, schedule_type, schedule_days, schedule_start_date, last_reminded_at
		from supplements where (user_id = ? and is_active = ? and reminder_times is not null)`, userID, true))
	if err != nil {
		return err
	}
	general, err := db.All[generalReminder](ctx, app.DB(), db.F(`
		select id, kind, meal_type, time, weekdays, enabled, last_reminded_at
		from reminders where (user_id = ? and enabled = ?)`, userID, true))
	if err != nil {
		return err
	}
	if len(taken) == 0 && len(general) == 0 {
		return nil
	}

	clock, err := localClock(now, zone)
	if err != nil {
		return err
	}
	subscriptions := &lazySubscriptions{userID: userID}

	if slices.ContainsFunc(taken, func(s reminderSupplement) bool { return s.at(clock.time) }) {
		logs, err := supplements.LogsForDate(ctx, userID, clock.date)
		if err != nil {
			return err
		}
		var logged []string
		for _, l := range logs {
			if l.SupplementID != nil {
				logged = append(logged, *l.SupplementID)
			}
		}
		due, err := dueReminders(now, zone, taken, logged)
		if err != nil {
			return err
		}
		ids := make([]string, len(due))
		for i, s := range due {
			ids[i] = s.ID
		}
		mine, err := claim[claimed](ctx, "supplements", ids, now, clock.minuteStart, "id, name")
		if err != nil {
			return err
		}
		if len(mine) > 0 {
			subs, err := subscriptions.get(ctx)
			if err != nil {
				return err
			}
			if _, err := sendToSubscriptions(ctx, subs, reminderPayload(mine, locale)); err != nil {
				return err
			}
		}
	}

	// Each general reminder is a message of its own.
	if !slices.ContainsFunc(general, func(r generalReminder) bool { return r.Time == clock.time }) {
		return nil
	}
	logged, err := loggedReminders(ctx, userID, clock.date, general)
	if err != nil {
		return err
	}
	due, err := dueGeneralReminders(now, zone, general, logged)
	if err != nil {
		return err
	}
	ids := make([]string, len(due))
	for i, r := range due {
		ids[i] = r.ID
	}
	mine, err := claim[claimedReminder](ctx, "reminders", ids, now, clock.minuteStart, "id, kind, meal_type")
	if err != nil || len(mine) == 0 {
		return err
	}
	subs, err := subscriptions.get(ctx)
	if err != nil {
		return err
	}
	for _, r := range mine {
		if _, err := sendToSubscriptions(ctx, subs, generalPayload(r, locale)); err != nil {
			return err
		}
	}
	return nil
}

// loggedReminders are the reminders whose thing the user already logged on their
// day: a weight, a sleep (by the day of waking) or a food in the meal.
func loggedReminders(ctx context.Context, userID, date string, general []generalReminder) ([]string, error) {
	weights, err := db.All[string](ctx, app.DB(), db.F(
		"select id from weight_entries where (user_id = ? and entry_date = ?) limit 1", userID, date))
	if err != nil {
		return nil, err
	}
	sleeps, err := db.All[string](ctx, app.DB(), db.F(
		"select id from sleep_entries where (user_id = ? and entry_date = ?) limit 1", userID, date))
	if err != nil {
		return nil, err
	}
	meals, err := db.All[string](ctx, app.DB(), db.F(
		"select distinct meal_type from food_entries where (user_id = ? and date = ?)", userID, date))
	if err != nil {
		return nil, err
	}
	var out []string
	for _, r := range general {
		var done bool
		switch r.Kind {
		case "weight":
			done = len(weights) > 0
		case "sleep":
			done = len(sleeps) > 0
		default:
			mealType := ""
			if r.MealType != nil {
				mealType = *r.MealType
			}
			done = slices.Contains(meals, mealType)
		}
		if done {
			out = append(out, r.ID)
		}
	}
	return out, nil
}

// dispatch is one tick: every user with a push subscription.
func dispatch(ctx context.Context, now time.Time) error {
	if _, ok := Config(); !ok {
		return nil
	}
	users, err := db.All[string](ctx, app.DB(), db.Raw("select distinct user_id from push_subscriptions"))
	if err != nil {
		return err
	}
	for _, userID := range users {
		if err := dispatchForUser(ctx, userID, now); err != nil {
			log.Printf("[push-reminders] Dispatch failed for user: %v", err)
			report.Error(ctx, err, report.Job("push-reminders"))
		}
	}
	return nil
}

func sendTest(ctx context.Context, userID string) (int, error) {
	_, locale, err := userContext(ctx, userID)
	if err != nil {
		return 0, err
	}
	subscriptions, err := list(ctx, userID)
	if err != nil {
		return 0, err
	}
	return sendToSubscriptions(ctx, subscriptions, js.NewObject(
		"title", messages.Text(locale, "push_test_title"),
		"body", messages.Text(locale, "push_test_body"),
		"tag", "push-test",
		"url", supplementsURL,
	))
}
