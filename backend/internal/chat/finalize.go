package chat

import (
	"context"
	"slices"
	"sync/atomic"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
)

// ending is RunEnding; reason "" is null.
type ending struct{ status, reason string }

type finalizeOptions struct {
	ending
	// The process that must still own a running run; omitted by request
	// handlers and sweeps.
	instanceID string
	// Statuses the run must be in; anything else is left alone.
	onlyIf []string
	// Only a running run whose heartbeat went stale (the restart sweep).
	requireStale bool
	// What a pending confirmation becomes, "" for cancelled.
	actionStatus string
}

var terminal = []string{"completed", "failed", "cancelled", "interrupted"}

var errorMessages = map[string]string{
	"not_configured":          "The assistant is not available right now.",
	"disabled":                "The assistant is not available right now.",
	"no_access":               "The assistant is not available for this account.",
	"user_budget_exhausted":   "This month's assistant budget is used up.",
	"global_budget_exhausted": "The assistant's budget for this month is used up.",
	"refusal":                 "The assistant declined to answer this request.",
	"conversation_too_long":   "This conversation is too long; start a new one.",
	"api_error":               "The assistant service returned an error. Try again.",
	"internal_error":          "The assistant stopped because of an internal error.",
	"images_unsupported":      "The assistant model of this account cannot read photos; start a new chat without photos.",
}

func notExecutedText(e ending) string {
	if e.status == "interrupted" {
		return "Not executed: the server restarted before this call ran. Nothing was changed."
	}
	switch e.reason {
	case "user_cancelled":
		return "Not executed: the user stopped the assistant before this call ran. Nothing was changed."
	case "superseded":
		return "Not executed: the user sent a new message instead of confirming. Nothing was changed."
	case "action_expired":
		return "Not executed: the user did not confirm in time. Nothing was changed."
	}
	reason := e.reason
	if reason == "" {
		reason = e.status
	}
	return "Not executed: the assistant stopped (" + reason + ") before this call ran. Nothing was changed."
}

const unknownOutcome = "Outcome unknown: the assistant stopped while this call ran. Check the data before retrying."

// onRunFinished is what finalizeRun does after a run ended: the worker sets it
// to start the next queued message.
var onRunFinished atomic.Pointer[func(context.Context, *db.ChatRunsRow)]

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func changesOfParts(parts []any) []actions.Change {
	var all []actions.Change
	for _, raw := range parts {
		if part := object(raw); part != nil && part.Get("type") == "tool" {
			for _, change := range list(part.Get("changes")) {
				all = append(all, object(change))
			}
		}
	}
	return actions.MergeChanges(all)
}

// jsonList is a list for a jsonb column, where an empty one is [] and not null.
func jsonList(changes []actions.Change) []any {
	out := make([]any, len(changes))
	for i, change := range changes {
		out[i] = change
	}
	return out
}

// finalizeRun ends a run exactly once: it resolves its pending confirmation,
// answers tool calls the transcript still owes a result (so the next turn is a
// valid request), stores the assistant message folded from the run's events,
// and emits message_completed and run_finished. It returns nil when the run was
// already finished or the conditions do not hold.
func finalizeRun(ctx context.Context, runID string, o finalizeOptions) (*db.ChatRunsRow, error) {
	current, err := db.One[db.ChatRunsRow](ctx, app.DB(), db.F("select ? from chat_runs where id = ?", columns(db.ChatRuns), runID))
	if err != nil || current == nil || slices.Contains(terminal, current.Status) {
		return nil, err
	}
	capability := capabilitySafe(ctx, current.UserID)
	var finished *db.ChatRunsRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) (err error) {
		finished, err = finalizeRunInTx(ctx, tx, current, o, capability)
		return err
	})
	if err != nil || finished == nil {
		return nil, err
	}
	notifyConversation(finished.ConversationID)
	if listener := onRunFinished.Load(); listener != nil {
		(*listener)(ctx, finished)
	}
	return finished, nil
}

// finalizeRunInTx is finalizeRun inside a transaction the caller owns (and
// commits, then notifies), e.g. a new message superseding a paused run after
// its checks.
func finalizeRunInTx(ctx context.Context, tx *db.Tx, current *db.ChatRunsRow, o finalizeOptions, capability Capability) (*db.ChatRunsRow, error) {
	locked, err := db.One[string](ctx, tx, db.F("select id from chat_conversations where id = ? for update", current.ConversationID))
	if err != nil || locked == nil {
		return nil, err
	}
	run, err := db.One[db.ChatRunsRow](ctx, tx, db.F("select ? from chat_runs where id = ? for update", columns(db.ChatRuns), current.ID))
	if err != nil || run == nil || slices.Contains(terminal, run.Status) {
		return nil, err
	}
	if o.onlyIf != nil && !slices.Contains(o.onlyIf, run.Status) {
		return nil, nil
	}
	if o.instanceID != "" && run.Status == "running" && (run.LeaseOwner == nil || *run.LeaseOwner != o.instanceID) {
		return nil, nil
	}
	if o.requireStale {
		stale := run.Status == "running" && (run.HeartbeatAt == nil || run.HeartbeatAt.Before(staleBefore()))
		if !stale {
			return nil, nil
		}
	}

	actionStatus := o.actionStatus
	if actionStatus == "" {
		actionStatus = "cancelled"
	}
	var before []event
	pending, err := db.All[db.ChatToolCallsRow](ctx, tx, db.F("update chat_tool_calls set ? where run_id = ? and action_status = ? ?",
		db.UpdateSet(db.ChatToolCalls, js.NewObject("actionStatus", actionStatus, "decidedAt", db.Raw("now()"))),
		run.ID, "pending", db.ChatToolCalls.Returning()))
	if err != nil {
		return nil, err
	}
	for _, action := range pending {
		if action.PartIndex == nil || run.AssistantMessageID == nil {
			continue
		}
		before = append(before, js.NewObject("type", "action_resolved", "runId", run.ID, "messageId", *run.AssistantMessageID,
			"partIndex", float64(*action.PartIndex), "actionId", action.ID, "status", actionStatus))
	}

	raw, err := loadRaw(ctx, tx, run.ConversationID)
	if err != nil {
		return nil, err
	}
	if dangling := danglingToolUses(raw); len(dangling) > 0 {
		ids := make([]any, len(dangling))
		for i, block := range dangling {
			ids[i] = block.Get("id")
		}
		calls, err := db.All[db.ChatToolCallsRow](ctx, tx, db.F("select ? from chat_tool_calls where conversation_id = ? and ?",
			columns(db.ChatToolCalls), run.ConversationID, db.In(db.Raw("tool_use_id"), ids)))
		if err != nil {
			return nil, err
		}
		results := make([]any, len(dangling))
		for i, block := range dangling {
			var call *db.ChatToolCallsRow
			for j := range calls {
				if calls[j].ToolUseID == str(block.Get("id")) {
					call = &calls[j]
				}
			}
			var text string
			isError := true
			switch {
			case call != nil && call.ResultText != nil:
				text, isError = *call.ResultText, call.IsError
			case call != nil && call.Execution != nil && *call.Execution == "started":
				text = unknownOutcome
			default:
				text = notExecutedText(o.ending)
			}
			results[i] = toolResult(block.Get("id"), text, isError)
		}
		if err := appendRaw(ctx, tx, run.ConversationID, &run.ID, []rawMessage{{role: "user", content: results}}); err != nil {
			return nil, err
		}
	}
	unknown, err := db.All[db.ChatToolCallsRow](ctx, tx, db.F("update chat_tool_calls set ? where run_id = ? and execution = ? ?",
		db.UpdateSet(db.ChatToolCalls, js.NewObject("execution", "unknown", "resultText", unknownOutcome, "isError", true, "finishedAt", db.Raw("now()"))),
		run.ID, "started", db.ChatToolCalls.Returning()))
	if err != nil {
		return nil, err
	}
	unknownChanges := map[string][]actions.Change{}
	var unknownInOrder []actions.Change
	for _, call := range unknown {
		changes := actions.PossibleChanges(call.ToolName, object(call.Input))
		if _, err := db.Exec(ctx, tx, db.F("update chat_tool_calls set ? where id = ?",
			db.UpdateSet(db.ChatToolCalls, js.NewObject("changes", jsonList(changes))), call.ID)); err != nil {
			return nil, err
		}
		unknownChanges[call.ToolUseID] = changes
		unknownInOrder = append(unknownInOrder, changes...)
	}

	if o.status == "failed" || o.status == "interrupted" {
		code := o.reason
		if code == "" {
			code = o.status
		}
		message := errorMessages[code]
		if message == "" {
			message = "The assistant stopped."
		}
		before = append(before, js.NewObject("type", "error", "runId", run.ID, "code", code, "error", message))
	}
	if _, err := appendEvents(ctx, tx, run.ConversationID, before); err != nil {
		return nil, err
	}

	var finalMessage *db.ChatMessagesRow
	changes := actions.MergeChanges(unknownInOrder)
	if run.AssistantMessageID != nil {
		messageID := *run.AssistantMessageID
		events, err := listRunEvents(ctx, tx, run.ConversationID, run.ID)
		if err != nil {
			return nil, err
		}
		closing, err := closeRunningParts(ctx, tx, run, messageID, foldParts(events), unknownChanges)
		if err != nil {
			return nil, err
		}
		if _, err := appendEvents(ctx, tx, run.ConversationID, closing); err != nil {
			return nil, err
		}
		parts := foldParts(append(events, closing...))
		changes = actions.MergeChanges(append(changesOfParts(parts), changes...))
		finalMessage, err = db.One[db.ChatMessagesRow](ctx, tx, db.F("update chat_messages set ? where id = ? ?",
			db.UpdateSet(db.ChatMessages, js.NewObject("parts", parts, "status", o.status, "reason", nullable(o.reason), "updatedAt", db.Raw("now()"))),
			messageID, db.ChatMessages.Returning()))
		if err != nil {
			return nil, err
		}
	}
	updated, err := db.One[db.ChatRunsRow](ctx, tx, db.F("update chat_runs set ? where id = ? ?",
		db.UpdateSet(db.ChatRuns, js.NewObject("status", o.status, "reason", nullable(o.reason), "changes", jsonList(changes),
			"leaseOwner", nil, "heartbeatAt", nil, "finishedAt", db.Raw("now()"), "updatedAt", db.Raw("now()"))),
		run.ID, db.ChatRuns.Returning()))
	if err != nil {
		return nil, err
	}
	view := serializeRun(updated)
	var closingEvents []event
	// Stop means stop: what waits behind the stopped answer waits for the user.
	if o.reason == "user_cancelled" {
		if closingEvents, err = holdQueue(ctx, tx, run.ConversationID, "stopped"); err != nil {
			return nil, err
		}
	}
	var messageID any
	if run.AssistantMessageID != nil {
		messageID = *run.AssistantMessageID
	}
	if finalMessage != nil {
		closingEvents = append(closingEvents, js.NewObject("type", "message_completed", "runId", run.ID,
			"messageId", finalMessage.ID, "message", serializeMessage(finalMessage)))
	}
	closingEvents = append(closingEvents, js.NewObject("type", "run_finished", "runId", run.ID, "messageId", messageID,
		"status", view.Status, "reason", view.Reason, "changed", view.Changed, "changes", view.Changes,
		"run", view, "capability", capability))
	if _, err := appendEvents(ctx, tx, run.ConversationID, closingEvents); err != nil {
		return nil, err
	}
	return updated, nil
}

// closeRunningParts gives each tool part still running a tool_finished with
// status error, and, for a write whose outcome is unknown, every domain it may
// have changed.
func closeRunningParts(ctx context.Context, tx *db.Tx, run *db.ChatRunsRow, messageID string, parts []any,
	unknownChanges map[string][]actions.Change,
) ([]event, error) {
	type running struct {
		part  *js.Object
		index int
	}
	var open []running
	for i, raw := range parts {
		if part := object(raw); part != nil && part.Get("type") == "tool" && part.Get("status") == "running" {
			open = append(open, running{part, i})
		}
	}
	if len(open) == 0 {
		return nil, nil
	}
	locale, err := userLocale(ctx, tx, run.UserID)
	if err != nil {
		return nil, err
	}
	summary := messages.Text(actions.ToLocale(locale), "chat_tool_stopped")
	out := make([]event, len(open))
	for i, r := range open {
		changes := unknownChanges[str(r.part.Get("toolUseId"))]
		if changes == nil {
			changes = []actions.Change{}
		}
		changed := actions.ChangedDomains(changes)
		if changed == nil {
			changed = []string{}
		}
		out[i] = js.NewObject("type", "tool_finished", "runId", run.ID, "messageId", messageID, "partIndex", float64(r.index),
			"toolUseId", r.part.Get("toolUseId"), "name", r.part.Get("name"), "status", "error", "summary", summary,
			"changed", changed, "changes", changes)
	}
	return out, nil
}

// userLocale is the user's locale, "" without one.
func userLocale(ctx context.Context, q db.Q, userID string) (string, error) {
	locale, err := db.One[*string](ctx, q, db.F("select locale from users where id = ?", userID))
	if err != nil || locale == nil || *locale == nil {
		return "", err
	}
	return **locale, nil
}

func staleBefore() time.Time { return clock.Now().Add(-config.ChatStaleRun).Truncate(time.Millisecond) }

func toolResult(toolUseID any, text string, isError bool) *js.Object {
	out := js.NewObject("type", "tool_result", "tool_use_id", toolUseID, "content", text)
	if isError {
		out.Set("is_error", true)
	}
	return out
}
