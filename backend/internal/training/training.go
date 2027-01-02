// Package training is the workout documents: sessions, plans, goals, own
// exercises and body measurements. Each is a row the client names, with its
// document in one column, written as a whole. The TypeScript server has none of
// this; only the schemas a request is read with come from there.
package training

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Kind is one sort of document.
type Kind struct {
	Table  *db.Table
	Schema string
	// key names the row in an answer, resource in a refusal.
	key, resource string
	// columns are what a validated request stores, nil for the request as it is.
	columns func(data *js.Object) (*js.Object, error)
}

var (
	Session     = &Kind{db.TrainingSessions, "trainingSessionWriteSchema", "session", "Workout", sessionColumns}
	Plan        = &Kind{db.TrainingPlans, "trainingPlanWriteSchema", "plan", "Training plan", nil}
	Goal        = &Kind{db.TrainingGoals, "trainingGoalWriteSchema", "goal", "Training goal", nil}
	Exercise    = &Kind{db.TrainingExercises, "trainingExerciseWriteSchema", "exercise", "Exercise", nil}
	Measurement = &Kind{db.TrainingMeasurements, "trainingMeasurementWriteSchema", "measurement", "Measurement", nil}
)

func instant(value any) (time.Time, error) {
	s, _ := value.(string)
	t, ok := js.ParseDate(s)
	if !ok {
		return t, errors.New("Invalid time value")
	}
	return t, nil
}

func sessionColumns(data *js.Object) (*js.Object, error) {
	started, err := instant(data.Get("startedAt"))
	if err != nil {
		return nil, err
	}
	var ended any
	if data.Get("endedAt") != nil {
		if ended, err = instant(data.Get("endedAt")); err != nil {
			return nil, err
		}
	}
	doc, _ := data.Get("doc").(*js.Object)
	return js.NewObject("date", data.Get("date"), "startedAt", started, "endedAt", ended,
		"planId", doc.Get("planId"), "netKcal", data.Get("netKcal"), "doc", doc), nil
}

// Columns is a new row of a validated request, without its owner, id and times.
func (k *Kind) Columns(data *js.Object) (*js.Object, error) {
	if k.columns == nil {
		return data.Clone(), nil
	}
	return k.columns(data)
}

// public are the columns of an answer: planId is only a copy of the document's,
// for queries.
func (k *Kind) public() db.Frag { return k.Table.ByKey("userId", "planId") }

// Upsert creates or replaces a row by its client id, nil when a newer edit is stored.
func (k *Kind) Upsert(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*js.Object, error) {
	data, invalid := zod.ParseInto[*js.Object](k.Schema, payload)
	if invalid != nil {
		return nil, invalid
	}
	row, err := k.Columns(data)
	if err != nil {
		return nil, err
	}
	row.Set("userId", userID).Set("id", id).Set("updatedAt", lww.Stamp(editedAt))
	stored, err := db.One[*js.Object](ctx, app.DB(), db.InsertInto(k.Table, row).Append(
		db.F("on conflict (user_id, id) do update set ?", db.UpdateSet(k.Table, row)),
		db.Where(lww.Guard(k.Table.Name+".updated_at", editedAt)),
		db.F("returning ?", k.public())))
	if err != nil || stored == nil {
		return nil, err
	}
	return *stored, nil
}

func (k *Kind) Delete(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from "+k.Table.Name+" where id = ? and user_id = ?", id, userID))
	return n > 0, err
}

const defaultPage = 100

var uuid = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// parseBefore reads the nextBefore of an earlier page, or an instant alone.
func parseBefore(value string) (db.Frag, error) {
	at, id, hasID := strings.Cut(value, "_")
	startedAt, ok := js.ParseDate(at)
	if !ok || (hasID && !uuid.MatchString(id)) {
		return db.Frag{}, api.Fail(400, "before must be the nextBefore of an earlier page or an instant")
	}
	if hasID {
		return db.F("(started_at, id) < (?::timestamptz, ?::uuid)", js.ISOString(startedAt), id), nil
	}
	return db.F("started_at < ?::timestamptz", js.ISOString(startedAt)), nil
}

// Sessions is a page of workouts as JSON, newest first, a running one included.
func Sessions(ctx context.Context, userID string, query *js.Object) ([]byte, error) {
	in, invalid := zod.ParseInto[struct {
		From   *string  `json:"from"`
		To     *string  `json:"to"`
		Before *string  `json:"before"`
		Limit  *float64 `json:"limit"`
	}]("trainingSessionsQuerySchema", query)
	if invalid != nil {
		return nil, invalid
	}
	limit := defaultPage
	if in.Limit != nil {
		limit = int(*in.Limit)
	}
	var from, to, before db.Frag
	if in.From != nil {
		from = db.F("date >= ?", *in.From)
	}
	if in.To != nil {
		to = db.F("date <= ?", *in.To)
	}
	if in.Before != nil && *in.Before != "" {
		var err error
		if before, err = parseBefore(*in.Before); err != nil {
			return nil, err
		}
	}
	var last *js.Object
	b, rows, err := list(ctx, "sessions", limit, db.F("select ? from training_sessions ? order by started_at desc, id desc limit ?",
		Session.public(), db.Where(db.F("user_id = ?", userID), from, to, before), limit+1),
		func(row *js.Object) { last = js.NewObject("startedAt", row.Get("startedAt"), "id", row.Get("id")) })
	if err != nil {
		return nil, err
	}
	var next any
	if rows > limit {
		at, _ := last.Get("startedAt").(time.Time)
		id, _ := last.Get("id").(string)
		next = js.ISOString(at) + "_" + id
	}
	return append(js.AppendJSON(append(b, `,"nextBefore":`...), next), '}'), nil
}

// All is the other lists as JSON, which have no pages.
func (k *Kind) All(ctx context.Context, userID, key, order string) ([]byte, error) {
	b, _, err := list(ctx, key, 0, db.F("select ? from "+k.Table.Name+" where user_id = ? order by "+order, k.public(), userID), nil)
	if err != nil {
		return nil, err
	}
	return append(b, '}'), nil
}

// list writes `{"key":[rows]`, of which it holds one at a time because a document
// can be large, and counts them. Rows past a limit above 0 are only counted.
func list(ctx context.Context, key string, limit int, query db.Frag, each func(row *js.Object)) ([]byte, int, error) {
	b := append(js.AppendJSON([]byte("{"), key), ":["...)
	start, rows := len(b), 0
	err := db.Each(ctx, app.DB(), query, func(row **js.Object) {
		if limit == 0 || rows < limit {
			if rows > 0 {
				b = append(b, ',')
			}
			b = js.AppendJSON(js.Reserve(b, start, rows, max(rows, limit)), *row)
			if each != nil {
				each(*row)
			}
		}
		rows++
	})
	if err != nil {
		return nil, 0, err
	}
	return append(b, ']'), rows, nil
}
