package mcp

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fasting"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/sleep"
)

func init() {
	Register(
		Tool{"log_sleep", logSleep},
		Tool{"get_sleep", getSleep},
		Tool{"update_sleep", updateSleep},
		Tool{"delete_sleep", deleteSleep},
		Tool{"list_fasts", listFasts},
		Tool{"log_fast", logFast},
		Tool{"update_fast", updateFast},
		Tool{"delete_fast", deleteFast},
	)
}

func logSleep(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	date, err := argDay(ctx, userID, a, "date")
	if err != nil {
		return nil, wrap("log sleep", err)
	}
	input := js.NewObject("durationMinutes", a.Get("durationMinutes"), "quality", a.Get("quality"), "entryDate", date)
	for _, key := range []string{"bedtime", "wakeTime", "wakeUps", "notes"} {
		v := a.Get(key)
		if js.IsNullish(v) {
			v = nil
		}
		input.Set(key, v)
	}
	entry, err := sleep.Create(ctx, userID, input, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "entryId", entry.ID, "entry", entry), nil
}

func getSleep(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	from, _ := a.Get("from").(string)
	to, _ := a.Get("to").(string)
	if from != "" || to != "" {
		if from == "" || to == "" {
			return js.NewObject("error", `Provide both "from" and "to" for a date range, or omit both for latest entry`), nil
		}
		entries, err := sleep.Range(ctx, userID, from, to)
		if err != nil {
			return nil, wrap("get sleep", err)
		}
		limit := sleep.DefaultLimit
		if v, ok := a.Get("limit").(float64); ok {
			limit = int(v)
		}
		return js.NewObject("entries", entries[:min(limit, len(entries))]), nil
	}
	latest, err := sleep.Latest(ctx, userID)
	if err != nil {
		return nil, wrap("get sleep", err)
	}
	if latest == nil {
		return js.NewObject("error", "No sleep entries found"), nil
	}
	return latest, nil
}

func updateSleep(ctx context.Context, userID string, args any) (any, error) {
	id, rest := idAndPatch(args, "id")
	entry, err := sleep.Update(ctx, userID, id, rest, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if entry == nil {
		return js.NewObject("error", "Sleep entry not found"), nil
	}
	return js.NewObject("success", true, "entryId", id), nil
}

func deleteSleep(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("id").(string)
	deleted, err := sleep.Delete(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete sleep", err)
	}
	if !deleted {
		return js.NewObject("error", "Sleep entry not found"), nil
	}
	return js.NewObject("success", true), nil
}

// The server only holds finished fasts; a running one lives on the device.
const (
	defaultFasts  = 30.0
	maxFastMs     = 14 * 24 * 60 * 60_000
	futureSlackMs = 5 * 60_000
)

func fastView(row fasting.Session) *js.Object {
	minutes := js.Round((js.Millis(row.EndedAt) - js.Millis(row.StartedAt)) / 60_000)
	return js.NewObject("id", row.ID, "startedAt", row.StartedAt, "endedAt", row.EndedAt,
		"targetHours", row.TargetHours, "durationMinutes", minutes,
		"targetReached", minutes >= float64(row.TargetHours*60))
}

// fastProblem says why an assistant may not record this fast: not finished, too
// long, or overlapping another.
func fastProblem(ctx context.Context, userID string, startedAt, endedAt time.Time, excludeID string) (string, error) {
	start, end := js.Millis(startedAt), js.Millis(endedAt)
	if end <= start {
		return "endedAt must be after startedAt", nil
	}
	if end > js.Millis(clock.Now())+futureSlackMs {
		return "endedAt is in the future: only a finished fast can be recorded", nil
	}
	if end-start > maxFastMs {
		return "A fast can last at most 14 days", nil
	}
	overlap, err := fasting.Overlapping(ctx, userID, startedAt, endedAt, excludeID)
	if err != nil || overlap == nil {
		return "", err
	}
	return "This overlaps the recorded fast " + overlap.ID + " from " + js.ISOString(overlap.StartedAt) +
		" to " + js.ISOString(overlap.EndedAt), nil
}

func listFasts(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	limit := defaultFasts
	if v, ok := a.Get("limit").(float64); ok {
		limit = v
	}
	from, _ := a.Get("from").(string)
	to, _ := a.Get("to").(string)
	sessions, err := fasting.List(ctx, userID, fasting.ListOptions{From: from, To: to, Limit: &limit})
	if err != nil {
		return nil, wrap("list fasts", err)
	}
	views := make([]any, len(sessions))
	for i, row := range sessions {
		views[i] = fastView(row)
	}
	return js.NewObject("fasts", views), nil
}

// instantOf is new Date of a validated timestamp.
func instantOf(v any) time.Time {
	text, _ := v.(string)
	t, _ := js.ParseDate(text)
	return t
}

func logFast(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	problem, err := fastProblem(ctx, userID, instantOf(a.Get("startedAt")), instantOf(a.Get("endedAt")), "")
	if err != nil {
		return nil, wrap("log fast", err)
	}
	if problem != "" {
		return js.NewObject("error", problem), nil
	}
	row, err := fasting.Upsert(ctx, userID, js.NewObject("startedAt", a.Get("startedAt"), "endedAt", a.Get("endedAt"),
		"targetHours", a.Get("targetHours")), nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if row == nil {
		return js.NewObject("error", "The fast could not be saved"), nil
	}
	return js.NewObject("success", true, "fastId", row.ID, "fast", fastView(*row)), nil
}

func updateFast(ctx context.Context, userID string, args any) (any, error) {
	id, patch := idAndPatch(args, "fastId")
	if !hasFields(patch) {
		return nothingToChange(), nil
	}
	started, ended := patch.Get("startedAt"), patch.Get("endedAt")
	if !js.IsUndefined(started) || !js.IsUndefined(ended) {
		current, err := fasting.Get(ctx, userID, id)
		if err != nil {
			return nil, wrap("update fast", err)
		}
		if current == nil {
			return js.NewObject("error", "Fast not found"), nil
		}
		from, to := current.StartedAt, current.EndedAt
		if !js.IsUndefined(started) {
			from = instantOf(started)
		}
		if !js.IsUndefined(ended) {
			to = instantOf(ended)
		}
		problem, err := fastProblem(ctx, userID, from, to, id)
		if err != nil {
			return nil, wrap("update fast", err)
		}
		if problem != "" {
			return js.NewObject("error", problem), nil
		}
	}
	row, err := fasting.Update(ctx, userID, id, patch, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if row == nil {
		return js.NewObject("error", "Fast not found"), nil
	}
	return js.NewObject("success", true, "fastId", id, "fast", fastView(*row)), nil
}

func deleteFast(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("fastId").(string)
	deleted, err := fasting.Delete(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete fast", err)
	}
	if !deleted {
		return js.NewObject("error", "Fast not found"), nil
	}
	return js.NewObject("success", true), nil
}
