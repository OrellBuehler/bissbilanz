// Package reminders is the reminders a user set up.
package reminders

import (
	"context"
	"errors"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type Reminder = db.RemindersRow

func columns() db.Frag { return db.Reminders.Columns("") }

func List(ctx context.Context, userID string) ([]Reminder, error) {
	return db.All[Reminder](ctx, app.DB(), db.F("select ? from reminders where user_id = ? order by time", columns(), userID))
}

// Get is nil for a reminder that is not the user's.
func Get(ctx context.Context, userID, id string) (*Reminder, error) {
	return db.One[Reminder](ctx, app.DB(), db.F("select ? from reminders where id = ? and user_id = ?", columns(), id, userID))
}

// mealTypeOf is the meal type a reminder of this kind keeps.
func mealTypeOf(data *js.Object) any {
	if v := data.Get("mealType"); data.Get("kind") == "meal" && !js.IsUndefined(v) {
		return v
	}
	return nil
}

func Create(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Reminder, error) {
	data, invalid := zod.ParseInto[*js.Object]("reminderCreateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	enabled := data.Get("enabled")
	if js.IsNullish(enabled) {
		enabled = true
	}
	row := js.NewObject("userId", userID, "kind", data.Get("kind"), "mealType", mealTypeOf(data),
		"time", data.Get("time"), "weekdays", data.Get("weekdays"), "enabled", enabled, "updatedAt", lww.Stamp(editedAt))
	created, err := db.One[Reminder](ctx, app.DB(), db.InsertInto(db.Reminders, row).Append(db.Reminders.Returning()))
	if err == nil && created == nil {
		return nil, errors.New("Failed to create reminder")
	}
	return created, err
}

// Update returns nil when no row matched, or when a newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Reminder, error) {
	data, invalid := zod.ParseInto[*js.Object]("reminderUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	set := data.Clone()
	// A change of kind takes the meal type with it, or a reminder that stops being
	// one for a meal would keep it and break the table's check.
	if data.Has("kind") {
		set.Set("mealType", mealTypeOf(data))
	}
	set.Set("updatedAt", lww.Stamp(editedAt))
	return db.One[Reminder](ctx, app.DB(), db.F("update reminders set ? ? ?",
		db.UpdateSet(db.Reminders, set),
		db.Where(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt)),
		db.Reminders.Returning()))
}

func Delete(ctx context.Context, userID, id string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from reminders where id = ? and user_id = ?", id, userID))
	return err
}
