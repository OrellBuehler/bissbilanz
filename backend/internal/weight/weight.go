// Package weight is the log of body weight.
package weight

import (
	"context"
	"errors"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type Entry = db.WeightEntriesRow

// Create stores the weight of a day, replacing the one it had.
func Create(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Entry, error) {
	data, invalid := zod.ParseInto[struct {
		WeightKg  float64 `json:"weightKg"`
		EntryDate string  `json:"entryDate"`
		Notes     *string `json:"notes"`
	}]("weightCreateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	row := js.NewObject("userId", userID, "weightKg", data.WeightKg, "entryDate", data.EntryDate,
		"loggedAt", clock.Now(), "notes", data.Notes, "updatedAt", lww.Stamp(editedAt))
	set := row.Clone()
	set.Delete("userId")
	set.Delete("entryDate")
	created, err := db.One[Entry](ctx, app.DB(), db.InsertInto(db.WeightEntries, row).Append(
		db.F("on conflict (user_id, entry_date) do update set ?", db.UpdateSet(db.WeightEntries, set)),
		db.WeightEntries.Returning()))
	if err != nil {
		// The original drops the cause here, so a constraint violation is a 500.
		return nil, errors.New(err.Error())
	}
	if created == nil {
		return nil, errors.New("Failed to create weight entry")
	}
	return created, nil
}

type DayWeight struct {
	EntryDate string  `json:"entryDate" db:"entry_date"`
	WeightKg  float64 `json:"weightKg" db:"weight_kg"`
}

func InRange(ctx context.Context, userID, from, to string) ([]DayWeight, error) {
	return db.All[DayWeight](ctx, app.DB(), db.F(`
		select entry_date, weight_kg from weight_entries
		where user_id = ? and entry_date >= ? and entry_date <= ?
		order by entry_date asc`, userID, from, to))
}

func List(ctx context.Context, userID string) ([]Entry, error) {
	return db.All[Entry](ctx, app.DB(), db.F(
		"select ? from weight_entries where user_id = ? order by logged_at desc", db.WeightEntries.Columns(""), userID))
}

type TrendPoint struct {
	EntryDate string  `json:"entry_date"`
	WeightKg  float64 `json:"weight_kg"`
	MovingAvg float64 `json:"moving_avg"`
}

// WithTrend is the last weight of each day with its 7-day average.
func WithTrend(ctx context.Context, userID, from, to string) ([]TrendPoint, error) {
	rows, err := db.All[DayWeight](ctx, app.DB(), db.F(`
		select distinct on (entry_date) entry_date, weight_kg from weight_entries
		where user_id = ? and entry_date >= ? and entry_date <= ?
		order by entry_date asc, logged_at desc`, userID, from, to))
	if err != nil {
		return nil, err
	}
	inputs := make([]analytics.WeightInput, len(rows))
	for i, r := range rows {
		inputs[i] = analytics.WeightInput{Date: r.EntryDate, WeightKg: r.WeightKg}
	}
	points := analytics.WeightMovingAverage(inputs, 7)
	out := make([]TrendPoint, len(points))
	for i, p := range points {
		out[i] = TrendPoint{p.Date, p.WeightKg, p.MovingAvg}
	}
	return out, nil
}

// Latest is nil before the first entry.
func Latest(ctx context.Context, userID string) (*Entry, error) {
	return db.One[Entry](ctx, app.DB(), db.F(
		"select ? from weight_entries where user_id = ? order by logged_at desc limit 1", db.WeightEntries.Columns(""), userID))
}

// Update returns nil when no row matched, or when a newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Entry, error) {
	data, invalid := zod.ParseInto[*js.Object]("weightUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	data.Set("updatedAt", lww.Stamp(editedAt))
	return db.One[Entry](ctx, app.DB(), db.F("update weight_entries set ? ? ?",
		db.UpdateSet(db.WeightEntries, data),
		db.Where(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt)),
		db.WeightEntries.Returning()))
}

func Delete(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from weight_entries where id = ? and user_id = ?", id, userID))
	return n > 0, err
}
