// Package goals is the daily targets.
package goals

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

type Goals = db.UserGoalsRow

// Get is nil before goals were set.
func Get(ctx context.Context, userID string) (*Goals, error) {
	return db.One[Goals](ctx, app.DB(), db.F("select ? from user_goals where user_id = ?", db.UserGoals.Columns(""), userID))
}

// Upsert returns nil when a newer edit is stored.
func Upsert(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Goals, error) {
	data, invalid := zod.ParseInto[*js.Object]("goalsSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	stamp := lww.Stamp(editedAt)
	row := js.NewObject("userId", userID).Assign(data).Set("updatedAt", stamp)
	set := data.Clone().Set("updatedAt", stamp)
	stmt := db.InsertInto(db.UserGoals, row).Append(
		db.F("on conflict (user_id) do update set ?", db.UpdateSet(db.UserGoals, set)),
		db.Where(lww.Guard("user_goals.updated_at", editedAt)),
		db.UserGoals.Returning())
	goal, err := db.One[Goals](ctx, app.DB(), stmt)
	if err == nil && goal == nil && editedAt == nil {
		return nil, errors.New("Failed to upsert goals")
	}
	return goal, err
}
