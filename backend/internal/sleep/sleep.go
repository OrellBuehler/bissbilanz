// Package sleep is the log of nights.
package sleep

import (
	"context"
	"errors"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type Entry = db.SleepEntriesRow

func columns() db.Frag { return db.SleepEntries.Columns("") }

// instant is `value ? new Date(value) : null`, of a text the schema has checked.
func instant(value any) any {
	if text, _ := value.(string); text != "" {
		t, _ := js.ParseDate(text)
		return t
	}
	return nil
}

func Create(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Entry, error) {
	data, invalid := zod.ParseInto[*js.Object]("sleepCreateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	orNull := func(key string) any {
		if v := data.Get(key); !js.IsUndefined(v) {
			return v
		}
		return nil
	}
	row := js.NewObject("userId", userID, "entryDate", data.Get("entryDate"),
		"durationMinutes", data.Get("durationMinutes"), "quality", data.Get("quality"),
		"bedtime", instant(data.Get("bedtime")), "wakeTime", instant(data.Get("wakeTime")),
		"wakeUps", orNull("wakeUps"), "notes", orNull("notes"),
		"loggedAt", clock.Now(), "updatedAt", lww.Stamp(editedAt))
	created, err := db.One[Entry](ctx, app.DB(), db.InsertInto(db.SleepEntries, row).Append(db.SleepEntries.Returning()))
	if err == nil && created == nil {
		return nil, errors.New("Failed to create sleep entry")
	}
	return created, err
}

func list(ctx context.Context, f db.Frag) (entries []Entry, err error) {
	err = db.Retry(ctx, func() error {
		entries, err = db.All[Entry](ctx, app.DB(), f)
		return err
	})
	return entries, err
}

// List is the newest nights.
func List(ctx context.Context, userID string, limit int) ([]Entry, error) {
	return list(ctx, db.F("select ? from sleep_entries where user_id = ? order by entry_date desc limit ?",
		columns(), userID, limit))
}

// DefaultLimit is how many nights a list without a range holds.
const DefaultLimit = 100

func Range(ctx context.Context, userID, startDate, endDate string) ([]Entry, error) {
	return list(ctx, db.F(
		"select ? from sleep_entries where user_id = ? and entry_date >= ? and entry_date <= ? order by entry_date desc",
		columns(), userID, startDate, endDate))
}

// Latest is nil before the first entry.
func Latest(ctx context.Context, userID string) (*Entry, error) {
	entries, err := List(ctx, userID, 1)
	if err != nil || len(entries) == 0 {
		return nil, err
	}
	return &entries[0], nil
}

// Update returns nil when no row matched, or when a newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Entry, error) {
	data, invalid := zod.ParseInto[*js.Object]("sleepUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	set := data.Clone().Set("updatedAt", lww.Stamp(editedAt))
	for _, key := range []string{"bedtime", "wakeTime"} {
		if v, ok := data.Lookup(key); ok {
			set.Set(key, instant(v))
		}
	}
	return db.One[Entry](ctx, app.DB(), db.F("update sleep_entries set ? ? ?",
		db.UpdateSet(db.SleepEntries, set),
		db.Where(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt)),
		db.SleepEntries.Returning()))
}

func Delete(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from sleep_entries where id = ? and user_id = ?", id, userID))
	return n > 0, err
}
