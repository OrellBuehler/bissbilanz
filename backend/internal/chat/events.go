package chat

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// An event is a ChatEvent: an object whose first key is its type.
type event = *js.Object

func object(v any) *js.Object {
	o, _ := v.(*js.Object)
	return o
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func list(v any) []any {
	l, _ := v.([]any)
	return l
}

// appendEvents writes events with consecutive seqs and returns the first seq.
// Bumping the conversation's counter locks its row until the transaction
// commits, so events of one conversation always become visible in seq order.
func appendEvents(ctx context.Context, tx *db.Tx, conversationID string, events []event) (int, error) {
	if len(events) == 0 {
		return 0, nil
	}
	next, err := db.One[int](ctx, tx, db.F(
		"update chat_conversations set next_seq = chat_conversations.next_seq + ? where id = ? returning next_seq",
		len(events), conversationID))
	if err != nil {
		return 0, err
	}
	if next == nil {
		return 0, errors.New("Chat conversation not found")
	}
	first := *next - len(events) + 1
	rows := make([]*js.Object, len(events))
	for i, e := range events {
		payload := e.Clone()
		payload.Delete("type")
		var runID any
		if payload.Has("runId") {
			runID = payload.Get("runId")
		}
		rows[i] = js.NewObject("conversationId", conversationID, "seq", float64(first+i), "runId", runID,
			"type", e.Get("type"), "payload", payload)
	}
	_, err = db.Exec(ctx, tx, db.InsertInto(db.ChatEvents, rows...))
	return first, err
}

func toRecord(row *db.ChatEventsRow) *js.Object {
	record := js.NewObject()
	if payload := object(row.Payload); payload != nil {
		record.Assign(payload)
	}
	return record.Set("type", row.Type).Set("seq", float64(row.Seq)).Set("createdAt", js.ISOString(row.CreatedAt))
}

func toRecords(rows []db.ChatEventsRow) []*js.Object {
	out := make([]*js.Object, len(rows))
	for i := range rows {
		out[i] = toRecord(&rows[i])
	}
	return out
}

func listEvents(ctx context.Context, q db.Q, conversationID string, after float64, limit int) ([]*js.Object, error) {
	rows, err := db.All[db.ChatEventsRow](ctx, q, db.F(
		"select ? from chat_events where conversation_id = ? and seq > ? order by seq asc limit ?",
		columns(db.ChatEvents), conversationID, after, limit))
	if err != nil {
		return nil, err
	}
	return toRecords(rows), nil
}

func listRunEvents(ctx context.Context, q db.Q, conversationID, runID string) ([]*js.Object, error) {
	rows, err := db.All[db.ChatEventsRow](ctx, q, db.F(
		"select ? from chat_events where conversation_id = ? and run_id = ? order by seq asc",
		columns(db.ChatEvents), conversationID, runID))
	if err != nil {
		return nil, err
	}
	return toRecords(rows), nil
}

func pruneTextDeltas(ctx context.Context) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from chat_events where type = ? and created_at < ?",
		"text_delta", clock.Now().Add(-config.ChatTextDeltaRetention).Truncate(time.Millisecond)))
	return err
}

var listeners = struct {
	sync.Mutex
	by map[string][]*func()
}{by: map[string][]*func(){}}

func subscribeConversation(conversationID string, listener func()) (unsubscribe func()) {
	listeners.Lock()
	defer listeners.Unlock()
	entry := &listener
	listeners.by[conversationID] = append(listeners.by[conversationID], entry)
	return func() {
		listeners.Lock()
		defer listeners.Unlock()
		rest := slices.DeleteFunc(listeners.by[conversationID], func(l *func()) bool { return l == entry })
		if len(rest) == 0 {
			delete(listeners.by, conversationID)
			return
		}
		listeners.by[conversationID] = rest
	}
}

func notifyConversation(conversationID string) {
	listeners.Lock()
	woken := slices.Clone(listeners.by[conversationID])
	listeners.Unlock()
	for _, listener := range woken {
		(*listener)()
	}
}

// partAt is parts[index] of a sparse array.
func partAt(parts []any, index int) *js.Object {
	if index < 0 || index >= len(parts) {
		return nil
	}
	return object(parts[index])
}

func setPart(parts []any, index int, part any) []any {
	if index < 0 {
		return parts
	}
	for len(parts) <= index {
		parts = append(parts, nil)
	}
	parts[index] = part
	return parts
}

// applyEvent applies one event to an assistant message's parts, the way clients
// do. A finished message is this fold over its run's events, so history renders
// the same as the live stream. A missing index is a hole.
func applyEvent(parts []any, e event) []any {
	number, _ := e.Get("partIndex").(float64)
	index := int(number)
	switch e.Get("type") {
	case "text_delta":
		if part := partAt(parts, index); part != nil && part.Get("type") == "text" {
			part.Set("text", concat(str(part.Get("text")), str(e.Get("text"))))
			return parts
		}
		return setPart(parts, index, js.NewObject("type", "text", "text", e.Get("text")))
	case "tool_started":
		return setPart(parts, index, js.NewObject("type", "tool", "toolUseId", e.Get("toolUseId"), "name", e.Get("name"),
			"label", e.Get("label"), "status", "running", "summary", nil, "changed", []any{}, "changes", []any{}))
	case "tool_finished":
		if part := partAt(parts, index); part != nil && part.Get("type") == "tool" {
			for _, key := range []string{"status", "summary", "changed", "changes"} {
				part.Set(key, e.Get(key))
			}
		}
	case "action_required":
		action := object(e.Get("action"))
		if action == nil {
			return parts
		}
		part := js.NewObject("type", "action", "actionId", action.Get("id"), "toolUseId", action.Get("toolUseId"),
			"name", action.Get("name"), "label", action.Get("label"), "status", "pending", "preview", action.Get("preview"))
		if str(action.Get("expiresAt")) != "" {
			part.Set("expiresAt", action.Get("expiresAt"))
		}
		return setPart(parts, index, part)
	case "action_resolved":
		if part := partAt(parts, index); part != nil && part.Get("type") == "action" {
			part.Set("status", e.Get("status"))
		}
	}
	return parts
}

// clonePart is structuredClone as far as applyEvent writes into a part.
func clonePart(v any) any {
	if part := object(v); part != nil {
		return part.Clone()
	}
	return v
}

// foldParts is foldParts(events): the parts without their holes.
func foldParts(events []event) []any {
	var parts []any
	for _, e := range events {
		parts = applyEvent(parts, e)
	}
	out := []any{}
	for _, part := range parts {
		if !js.IsNullish(part) {
			out = append(out, part)
		}
	}
	return out
}
