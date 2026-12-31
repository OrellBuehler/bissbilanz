// Package fasting is the log of completed fasts.
package fasting

import (
	"context"
	"errors"
	"math"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type Session = db.FastingSessionsRow

// ListOptions bounds a list by the start of the fasts; "" and nil leave it open.
type ListOptions struct {
	From, To string
	Limit    *float64
}

func columns() db.Frag { return db.FastingSessions.Columns("") }

// instant is new Date of a text the schema has checked.
func instant(text string) time.Time {
	t, _ := js.ParseDate(text)
	return t
}

// bound is a condition on the start; a text that is no date fails the query.
func bound(condition, text string) (db.Frag, error) {
	t, ok := js.ParseDate(text)
	if !ok {
		return db.Frag{}, errors.New("Invalid time value")
	}
	return db.F(condition, t), nil
}

func List(ctx context.Context, userID string, o ListOptions) ([]Session, error) {
	conditions := []db.Frag{db.F("user_id = ?", userID)}
	for _, b := range []struct{ condition, text string }{{"started_at >= ?", o.From}, {"started_at <= ?", o.To}} {
		if b.text == "" {
			continue
		}
		f, err := bound(b.condition, b.text)
		if err != nil {
			return nil, err
		}
		conditions = append(conditions, f)
	}
	limit := 100.0
	if o.Limit != nil {
		limit = *o.Limit
	}
	return db.All[Session](ctx, app.DB(), db.F("select ? from fasting_sessions ? order by started_at desc limit ?",
		columns(), db.Where(conditions...), math.Min(math.Max(limit, 1), 500)))
}

// Get is nil for a fast that is not the user's.
func Get(ctx context.Context, userID, id string) (*Session, error) {
	return db.One[Session](ctx, app.DB(), db.F(
		"select ? from fasting_sessions where id = ? and user_id = ?", columns(), id, userID))
}

// Overlapping is a recorded fast that overlaps [startedAt, endedAt), other than
// excludeID unless that is "".
func Overlapping(ctx context.Context, userID string, startedAt, endedAt time.Time, excludeID string) (*Session, error) {
	var excluded db.Frag
	if excludeID != "" {
		excluded = db.F("id <> ?", excludeID)
	}
	return db.One[Session](ctx, app.DB(), db.F("select ? from fasting_sessions ? order by started_at desc limit 1",
		columns(), db.Where(db.F("user_id = ?", userID), db.F("started_at < ?", endedAt), db.F("ended_at > ?", startedAt), excluded)))
}

type input struct {
	ID          *string  `json:"id"`
	StartedAt   *string  `json:"startedAt"`
	EndedAt     *string  `json:"endedAt"`
	TargetHours *float64 `json:"targetHours"`
}

// values are the columns the input gives.
func (in input) values(row *js.Object) *js.Object {
	if in.StartedAt != nil {
		row.Set("startedAt", instant(*in.StartedAt))
	}
	if in.EndedAt != nil {
		row.Set("endedAt", instant(*in.EndedAt))
	}
	if in.TargetHours != nil {
		row.Set("targetHours", *in.TargetHours)
	}
	return row
}

// Upsert creates or replaces a fast under the id the app minted, so that a retry
// lands on the same row. Nil means the row is someone else's or newer.
func Upsert(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Session, error) {
	data, invalid := zod.ParseInto[input]("fastingSessionUpsertSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	set := data.values(js.NewObject("userId", userID)).Set("updatedAt", lww.Stamp(editedAt))
	row := set.Clone()
	if data.ID != nil {
		row.Set("id", *data.ID)
	}
	return db.One[Session](ctx, app.DB(), db.InsertInto(db.FastingSessions, row).Append(
		db.F("on conflict (id) do update set ?", db.UpdateSet(db.FastingSessions, set)),
		db.Where(db.F("fasting_sessions.user_id = ?", userID), lww.Guard("fasting_sessions.updated_at", editedAt)),
		db.FastingSessions.Returning()))
}

// Update returns nil when no row matched, or when a newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Session, error) {
	data, invalid := zod.ParseInto[input]("fastingSessionUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	set := data.values(js.NewObject()).Set("updatedAt", lww.Stamp(editedAt))
	return db.One[Session](ctx, app.DB(), db.F("update fasting_sessions set ? ? ?",
		db.UpdateSet(db.FastingSessions, set),
		db.Where(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt)),
		db.FastingSessions.Returning()))
}

func Delete(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from fasting_sessions where id = ? and user_id = ?", id, userID))
	return n > 0, err
}
