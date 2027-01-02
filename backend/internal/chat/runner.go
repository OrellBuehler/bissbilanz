package chat

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const declinedResult = "The user declined this action in the app. Nothing was changed."

// Server tools shown as tool parts. Code execution blocks that the web tools
// trigger internally are not shown.
var (
	shownServerTools   = []string{"web_search", "web_fetch"}
	shownServerResults = []string{"web_search_tool_result", "web_fetch_tool_result"}
)

// stopReason says why the caller aborted a run: "cancel", "gate", "deleted" or
// "" for none.
type stopReason = string

type serverTool struct {
	part int
	name string
}

type pendingAction struct {
	callID string
	event  event
}

type runContext struct {
	ctx context.Context
	// signal is done when the run is to stop; the database work goes on.
	signal                                    context.Context
	run                                       *db.ChatRunsRow
	fence                                     fence
	userID, conversationID, messageID, locale string
	route                                     *claude.ModelRoute
	snapshot                                  *promptSnapshot
	raw                                       []rawMessage
	images                                    map[string]*string
	writer                                    *eventWriter
	iterations                                int
	changes                                   []actions.Change
	unconfirmedWrites                         int
	container                                 string
	serverTools                               map[string]serverTool
	pending                                   *pendingAction
	repaired, repairsReported                 bool
}

func hasUnansweredServerTool(content []any) bool {
	answered := map[string]bool{}
	for _, block := range content {
		if o := object(block); o.Has("tool_use_id") {
			answered[str(o.Get("tool_use_id"))] = true
		}
	}
	return slices.ContainsFunc(content, func(block any) bool {
		o := object(block)
		return blockType(block) == "server_tool_use" && o.Has("id") && !answered[str(o.Get("id"))]
	})
}

func asRecord(v any) *js.Object {
	if o := object(v); o != nil {
		return o
	}
	return js.NewObject()
}

func apiError(err error) *claude.APIError {
	var e *claude.APIError
	if errors.As(err, &e) {
		return e
	}
	return nil
}

func isPromptTooLong(err error) bool {
	e := apiError(err)
	return e != nil && e.Status == 400 && e.Topic == claude.TopicPromptTooLong
}

// isWebFetchRejection is a 400 about the web fetch tool. Once the process knows
// web fetch is rejected, any other 400 of a prompt that still declares it
// counts too; the call without it decides.
func isWebFetchRejection(err error) bool {
	e := apiError(err)
	return e != nil && e.Kind == claude.KindInvalidRequest && e.Status == 400 && !isPromptTooLong(err) &&
		(claude.IsWebFetchRejected() || e.Topic == claude.TopicWebFetch)
}

func sleep(signal context.Context, d time.Duration) error {
	if signal.Err() != nil {
		return claude.ErrAborted
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-signal.Done():
		return claude.ErrAborted
	}
}

func claimRun(ctx context.Context, runID, instanceID string) (*db.ChatRunsRow, error) {
	return db.One[db.ChatRunsRow](ctx, app.DB(), db.F("update chat_runs set ? where id = ? and status = ? ?",
		db.UpdateSet(db.ChatRuns, js.NewObject("status", "running", "leaseOwner", instanceID, "heartbeatAt", db.Raw("now()"),
			"startedAt", db.Raw("coalesce(chat_runs.started_at, now())"), "updatedAt", db.Raw("now()"))),
		runID, "queued", db.ChatRuns.Returning()))
}

func heartbeat(ctx context.Context, runID, instanceID string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("update chat_runs set heartbeat_at = now() where id = ? and lease_owner = ? and status = ?",
		runID, instanceID, "running"))
	return n > 0, err
}

// startMessage creates or resumes the assistant message; fenced, so it can
// never follow run_finished.
func startMessage(ctx context.Context, run *db.ChatRunsRow, f fence, model string) (string, []any, error) {
	setModel := func(tx *db.Tx, set *js.Object) (*db.ChatRunsRow, error) {
		return db.One[db.ChatRunsRow](ctx, tx, db.F("update chat_runs set ? where id = ? ?",
			db.UpdateSet(db.ChatRuns, set), run.ID, db.ChatRuns.Returning()))
	}
	if run.AssistantMessageID != nil && *run.AssistantMessageID != "" {
		messageID := *run.AssistantMessageID
		parts := []any{}
		err := fenced(ctx, f, func(tx *db.Tx) error {
			message, err := db.One[db.ChatMessagesRow](ctx, tx, db.F("select ? from chat_messages where id = ?",
				columns(db.ChatMessages), messageID))
			if err != nil {
				return err
			}
			updated, err := setModel(tx, js.NewObject("model", model, "updatedAt", db.Raw("now()")))
			if err != nil {
				return err
			}
			if updated == nil {
				updated = run
			}
			_, err = appendEvents(ctx, tx, run.ConversationID, []event{
				js.NewObject("type", "run_resumed", "runId", run.ID, "messageId", messageID, "run", serializeRun(updated)),
			})
			if message != nil {
				for _, part := range list(message.Parts) {
					parts = append(parts, clonePart(part))
				}
			}
			return err
		})
		return messageID, parts, err
	}
	var messageID string
	err := fenced(ctx, f, func(tx *db.Tx) error {
		message, err := db.One[string](ctx, tx, db.InsertInto(db.ChatMessages, js.NewObject(
			"conversationId", run.ConversationID, "userId", run.UserID, "runId", run.ID, "role", "assistant",
			"status", "in_progress", "parts", []any{},
		)).Append(db.Raw(`returning "id"`)))
		if err != nil {
			return err
		}
		messageID = *message
		updated, err := setModel(tx, js.NewObject("assistantMessageId", messageID, "model", model, "updatedAt", db.Raw("now()")))
		if err != nil {
			return err
		}
		_, err = appendEvents(ctx, tx, run.ConversationID, []event{
			js.NewObject("type", "run_started", "runId", run.ID, "messageId", messageID, "run", serializeRun(updated)),
		})
		return err
	})
	return messageID, []any{}, err
}

func loadModelsAndLocale(ctx context.Context, userID string) ([]string, string, error) {
	access, err := db.One[claude.ModelChoice](ctx, app.DB(), db.F(
		"select model, fallback_models, task_model, task_fallback_models from claude_access where user_id = ?", userID))
	if err != nil {
		return nil, "", err
	}
	locale, err := userLocale(ctx, app.DB(), userID)
	if err != nil {
		return nil, "", err
	}
	models, err := claude.LoadModelList(ctx, app.DB(), access, claude.ChatModels)
	return models, locale, err
}

func countUnconfirmedWrites(ctx context.Context, runID string) (int, error) {
	count, err := db.One[int](ctx, app.DB(), db.F(
		"select count(*) from chat_tool_calls where run_id = ? and kind = ? and execution is not null", runID, "write"))
	if err != nil || count == nil {
		return 0, err
	}
	return *count, nil
}

func assertLease(ctx context.Context, f fence) error {
	run, err := db.One[string](ctx, app.DB(), db.F("select id from chat_runs where id = ? and status = ? and lease_owner = ?",
		f.runID, "running", f.instanceID))
	if err != nil {
		return err
	}
	if run == nil {
		return errLeaseLost
	}
	return nil
}

// regate runs before every model call and tool batch: still owned, not
// stopped, gates open.
func (c *runContext) regate() error {
	if c.signal.Err() != nil {
		return claude.ErrAborted
	}
	if err := assertLease(c.ctx, c.fence); err != nil {
		return err
	}
	return claude.AssertGates(c.ctx, c.userID)
}

func (c *runContext) saveIterations() error {
	_, err := db.Exec(c.ctx, app.DB(), db.F("update chat_runs set ? where id = ?",
		db.UpdateSet(db.ChatRuns, js.NewObject("iterations", float64(c.iterations), "updatedAt", db.Raw("now()"))), c.run.ID))
	return err
}

type toolOutcome struct {
	paused bool
	result *js.Object
}

func (c *runContext) loadToolCall(toolUseID string) (*db.ChatToolCallsRow, error) {
	return db.One[db.ChatToolCallsRow](c.ctx, app.DB(), db.F(
		"select ? from chat_tool_calls where conversation_id = ? and tool_use_id = ?",
		columns(db.ChatToolCalls), c.conversationID, toolUseID))
}

func (c *runContext) recordAnswer(id, text string, isError bool) error {
	_, err := db.Exec(c.ctx, app.DB(), db.F("update chat_tool_calls set ? where id = ?",
		db.UpdateSet(db.ChatToolCalls, js.NewObject("resultText", text, "isError", isError, "changes", []any{}, "finishedAt", db.Raw("now()"))), id))
	return err
}

func isID(id any) (string, bool) {
	text, ok := id.(string)
	return text, ok && uuidPattern.MatchString(text)
}

func (c *runContext) exists(query db.Frag) (bool, error) {
	row, err := db.One[string](c.ctx, app.DB(), query)
	return row != nil, err
}

// hasEntries says whether the diary counts the food or recipe of the column.
func (c *runContext) hasEntries(column string, id any) (bool, error) {
	text, ok := isID(id)
	if !ok {
		return false, nil
	}
	return c.exists(db.F("select id from food_entries where user_id = ? and ? = ? limit ?", c.userID, db.Raw(column), text, 1))
}

func (c *runContext) inLoggedRecipe(foodID any) (bool, error) {
	text, ok := isID(foodID)
	if !ok {
		return false, nil
	}
	return c.exists(db.F(`select food_entries.id from recipe_ingredients
		inner join food_entries on food_entries.recipe_id = recipe_ingredients.recipe_id
		where recipe_ingredients.food_id = ? and food_entries.user_id = ? limit ?`, text, c.userID, 1))
}

func (c *runContext) photoOf(table string, id any) (*string, error) {
	text, ok := isID(id)
	if !ok {
		return nil, nil
	}
	source := "recipes"
	if table == "foods" {
		source = "foods"
	}
	photo, err := db.One[*string](c.ctx, app.DB(), db.F("select image_url from "+source+" where id = ? and user_id = ?", text, c.userID))
	if err != nil || photo == nil {
		return nil, err
	}
	return *photo, nil
}

func (c *runContext) confirmLookup() actions.ConfirmLookup {
	return actions.ConfirmLookup{
		FoodInUse: func(_ context.Context, id any) (bool, error) {
			if used, err := c.hasEntries("food_id", id); err != nil || used {
				return used, err
			}
			return c.inLoggedRecipe(id)
		},
		RecipeHasEntries: func(_ context.Context, id any) (bool, error) { return c.hasEntries("recipe_id", id) },
		PhotoOf:          func(_ context.Context, table string, id any) (*string, error) { return c.photoOf(table, id) },
		DayProperties: func(ctx context.Context, date any) (*js.Object, error) {
			return actions.LoadDayDetails(ctx, c.userID, date)
		},
		AssistantLabels: func(ctx context.Context, table string, id any) ([]string, error) {
			return actions.LoadAssistantLabels(ctx, c.userID, table, id)
		},
		PreferenceLists: func(ctx context.Context) (actions.PreferenceLists, error) {
			return actions.LoadPreferenceLists(ctx, c.userID)
		},
	}
}

func (c *runContext) today(ctx context.Context) (string, error) { return userToday(ctx, c.userID) }

func isWrite(policy *actions.Policy) bool {
	return policy != nil && (policy.Kind == actions.Write || policy.Kind == actions.Confirm)
}

func ensureList(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// execute runs one tool call through the MCP server (same validation and user
// scoping as MCP), with tool_started and tool_finished events. The ledger row
// is claimed with execution "started" in a fenced transaction first, so a write
// never runs twice and never runs for a run that was finished elsewhere.
func (c *runContext) execute(callID string, block, input *js.Object) (*js.Object, error) {
	id, name := str(block.Get("id")), str(block.Get("name"))
	claimed := false
	err := fenced(c.ctx, c.fence, func(tx *db.Tx) error {
		n, err := db.Exec(c.ctx, tx, db.F("update chat_tool_calls set execution = ? where id = ? and execution is null", "started", callID))
		claimed = n > 0
		return err
	})
	if err != nil {
		return nil, err
	}
	if !claimed {
		text := "Outcome unknown: this call was already started once. Check the data before retrying."
		if err := c.recordAnswer(callID, text, true); err != nil {
			return nil, err
		}
		return toolResult(id, text, true), nil
	}
	policy := actions.ToolPolicy(name)
	part := c.writer.nextPartIndex()
	c.writer.emit(js.NewObject("type", "tool_started", "runId", c.run.ID, "messageId", c.messageID, "partIndex", float64(part),
		"toolUseId", id, "name", name, "label", actions.ToolLabel(name, c.locale)))
	writes := isWrite(policy)
	var before *string
	if writes && policy.ReadsEntryBefore {
		if before, err = entryDate(c.ctx, c.userID, input.Get("entryId")); err != nil {
			return nil, err
		}
	}
	var output toolOutput
	if result, err := callTool(c.ctx, c.userID, name, input); err != nil {
		report.Error(c.ctx, err, report.Job("chat-tool"), report.Extra("tool", name))
		output = toolOutput{text: `{"error":"The tool could not be run."}`, isError: true}
	} else {
		output = formatToolResult(c.ctx, result)
	}
	var changes []actions.Change
	if writes && !output.isError {
		reported, err := policy.Changes(c.ctx, actions.ChangeContext{
			Input: input, Result: output.structured, EntryDateBefore: before,
			Lookup: actions.ChangeLookup{
				Today: c.today,
				EntryDate: func(ctx context.Context, id any) (*string, error) {
					return entryDate(ctx, c.userID, id)
				},
			},
		})
		if err != nil {
			return nil, err
		}
		changes = actions.MergeChanges(reported)
	}
	execution := "succeeded"
	if output.isError {
		execution = "failed"
	}
	if _, err := db.Exec(c.ctx, app.DB(), db.F("update chat_tool_calls set ? where id = ?",
		db.UpdateSet(db.ChatToolCalls, js.NewObject("execution", execution, "resultText", output.text, "isError", output.isError,
			"changes", jsonList(changes), "finishedAt", db.Raw("now()"))), callID)); err != nil {
		return nil, err
	}
	if len(changes) > 0 {
		c.changes = actions.MergeChanges(append(slices.Clone(c.changes), changes...))
		if _, err := db.Exec(c.ctx, app.DB(), db.F("update chat_runs set ? where id = ?",
			db.UpdateSet(db.ChatRuns, js.NewObject("changes", jsonList(c.changes), "updatedAt", db.Raw("now()"))), c.run.ID)); err != nil {
			return nil, err
		}
	}
	status := "ok"
	if output.isError {
		status = "error"
	}
	c.writer.emit(js.NewObject("type", "tool_finished", "runId", c.run.ID, "messageId", c.messageID, "partIndex", float64(part),
		"toolUseId", id, "name", name, "status", status, "summary", errorSummary(output),
		"changed", ensureList(actions.ChangedDomains(changes)), "changes", jsonList(changes)))
	return toolResult(id, output.text, output.isError), nil
}

func (c *runContext) handleToolUse(block *js.Object, index int) (toolOutcome, error) {
	id, name := str(block.Get("id")), str(block.Get("name"))
	answered := func(result *js.Object, err error) (toolOutcome, error) { return toolOutcome{result: result}, err }
	existing, err := c.loadToolCall(id)
	if err != nil {
		return toolOutcome{}, err
	}
	if existing != nil && existing.ResultText != nil {
		return answered(toolResult(id, *existing.ResultText, existing.IsError), nil)
	}
	if existing != nil {
		status := ""
		if existing.ActionStatus != nil {
			status = *existing.ActionStatus
		}
		switch status {
		case "pending":
			return toolOutcome{paused: true}, nil
		case "approved":
			return answered(c.execute(existing.ID, block, asRecord(existing.Input)))
		case "rejected":
			return answered(toolResult(id, declinedResult, true), c.recordAnswer(existing.ID, declinedResult, true))
		}
		text := "Outcome unknown: this call was interrupted. Check the data before retrying."
		return answered(toolResult(id, text, true), c.recordAnswer(existing.ID, text, true))
	}

	policy := actions.ToolPolicy(name)
	offered := policy
	if offered != nil && offered.Kind == actions.Excluded {
		offered = nil
	}
	// A write is decided, shown and run with the input as the tool parses it
	// (coerced and defaulted), never with the model's raw arguments.
	input, invalid := asRecord(block.Get("input")), ""
	if offered != nil && offered.Kind != actions.Read {
		parsed, problem := mcp.ParseInput(name, input)
		if problem != "" {
			invalid = problem
		} else {
			input = asRecord(parsed)
		}
	}
	needed := []actions.Approval{}
	if offered != nil && offered.Kind != actions.Read && invalid == "" {
		asks, err := actions.NeedsConfirmation(c.ctx, offered, input, c.confirmLookup())
		if err != nil {
			return toolOutcome{}, err
		}
		if asks {
			needed = actions.ApprovalsFor(offered, input)
		}
		if c.unconfirmedWrites >= config.MaxUnconfirmedWritesPerRun {
			needed = append(needed, actions.BulkChanges)
		}
	}
	confirm := false
	if len(needed) > 0 {
		approvals, err := actions.LoadApprovals(c.ctx, c.userID)
		if err != nil {
			return toolOutcome{}, err
		}
		confirm = !approvals.PreApproved(needed)
	}
	kind := actions.Read
	switch {
	case confirm:
		kind = actions.Confirm
	case len(needed) > 0:
		// A confirm tool that runs without a card counts as an unconfirmed write.
		kind = actions.Write
	case offered != nil:
		kind = offered.Kind
	}
	row, err := db.One[string](c.ctx, app.DB(), db.InsertInto(db.ChatToolCalls, js.NewObject(
		"conversationId", c.conversationID, "userId", c.userID, "runId", c.run.ID, "messageId", c.messageID,
		"toolUseId", id, "toolName", name, "kind", kind, "input", input,
	)).Append(db.Raw(`on conflict do nothing returning "id"`)))
	if err != nil {
		return toolOutcome{}, err
	}
	if row == nil {
		return c.handleToolUse(block, index)
	}

	rejection := ""
	switch {
	case offered == nil:
		rejection = "Unknown tool " + name + "."
	case index >= config.MaxToolCallsPerResponse:
		rejection = "Too many tool calls in one response. Make fewer calls per turn."
	default:
		rejection = invalid
	}
	refuse := func(message string) (toolOutcome, error) {
		text := string(js.Stringify(js.NewObject("error", message)))
		return answered(toolResult(id, text, true), c.recordAnswer(*row, text, true))
	}
	if rejection != "" {
		return refuse(rejection)
	}

	if !confirm {
		if kind == actions.Write {
			c.unconfirmedWrites++
		}
		return answered(c.execute(*row, block, input))
	}

	preview, err := actions.BuildActionPreview(c.ctx, name, input, actions.PreviewContext{
		UserID: c.userID, Locale: c.locale, Today: c.today,
	})
	if err != nil {
		return toolOutcome{}, err
	}
	if preview.Preview == nil {
		return refuse(preview.Error)
	}
	// The action turns pending only in the transaction that pauses the run, so it
	// is never listed or decided before the run waits for it.
	part := c.writer.nextPartIndex()
	var action *db.ChatToolCallsRow
	err = fenced(c.ctx, c.fence, func(tx *db.Tx) (err error) {
		action, err = db.One[db.ChatToolCallsRow](c.ctx, tx, db.F("update chat_tool_calls set ? where id = ? ?",
			db.UpdateSet(db.ChatToolCalls, js.NewObject("input", preview.Input, "preview", preview.Preview, "partIndex", float64(part),
				"expiresAt", clock.Now().Add(config.ActionTTL).Truncate(time.Millisecond))),
			*row, db.ChatToolCalls.Returning()))
		return err
	})
	if err != nil {
		return toolOutcome{}, err
	}
	pending := "pending"
	action.ActionStatus = &pending
	required := js.NewObject("type", "action_required", "runId", c.run.ID, "messageId", c.messageID, "partIndex", float64(part),
		"action", serializeAction(action, c.locale))
	// applyEvent reads the event as an object.
	parsed, err := js.Parse(js.Stringify(required))
	if err != nil {
		return toolOutcome{}, err
	}
	c.writer.apply(object(parsed))
	c.pending = &pendingAction{callID: *row, event: required}
	return toolOutcome{paused: true}, nil
}

// processToolUses answers the open tool calls of the last assistant turn in
// order; it reports whether the run paused at a confirmation.
func (c *runContext) processToolUses() (bool, error) {
	toolUses := danglingToolUses(c.raw)
	if err := c.regate(); err != nil {
		return false, err
	}
	results := []any{}
	for index, block := range toolUses {
		if c.signal.Err() != nil {
			return false, claude.ErrAborted
		}
		outcome, err := c.handleToolUse(block, index)
		if err != nil || outcome.paused {
			return outcome.paused, err
		}
		results = append(results, outcome.result)
	}
	message := rawMessage{role: "user", content: results}
	if err := fenced(c.ctx, c.fence, func(tx *db.Tx) error {
		return appendRaw(c.ctx, tx, c.conversationID, &c.run.ID, []rawMessage{message})
	}); err != nil {
		return false, err
	}
	c.raw = append(c.raw, message)
	return false, nil
}

func serverToolFailed(block *js.Object) bool {
	content := object(block.Get("content"))
	if content == nil {
		return false
	}
	kind, ok := content.Get("type").(string)
	return ok && strings.HasSuffix(kind, "_error")
}

// waitingServerPart finds the part of a server tool called beside client tools:
// it runs on a later call, which can be in a run resumed after a confirmation.
func (c *runContext) waitingServerPart(toolUseID string) (serverTool, bool) {
	for i, raw := range c.writer.parts {
		if part := object(raw); part != nil && part.Get("type") == "tool" && part.Get("toolUseId") == toolUseID && part.Get("status") == "running" {
			return serverTool{i, str(part.Get("name"))}, true
		}
	}
	return serverTool{}, false
}

// onServerBlock turns the blocks of web search and fetch, which run on the
// API's side within one response, into tool parts as they stream in.
func (c *runContext) onServerBlock(raw any) {
	block := object(raw)
	if block == nil {
		return
	}
	switch kind := str(block.Get("type")); {
	case kind == "text":
		c.writer.endText()
	case kind == "server_tool_use":
		id, name := str(block.Get("id")), str(block.Get("name"))
		if !slices.Contains(shownServerTools, name) {
			return
		}
		part := c.writer.nextPartIndex()
		c.serverTools[id] = serverTool{part, name}
		c.writer.emit(js.NewObject("type", "tool_started", "runId", c.run.ID, "messageId", c.messageID, "partIndex", float64(part),
			"toolUseId", id, "name", name, "label", actions.ToolLabel(name, c.locale)))
	case slices.Contains(shownServerResults, kind) && block.Has("tool_use_id"):
		id := str(block.Get("tool_use_id"))
		started, ok := c.serverTools[id]
		if !ok {
			if started, ok = c.waitingServerPart(id); !ok {
				return
			}
		}
		delete(c.serverTools, id)
		status := "ok"
		if serverToolFailed(block) {
			status = "error"
		}
		c.writer.emit(js.NewObject("type", "tool_finished", "runId", c.run.ID, "messageId", c.messageID, "partIndex", float64(started.part),
			"toolUseId", id, "name", started.name, "status", status, "summary", nil, "changed", []any{}, "changes", []any{}))
	}
}

type progress struct{ streamed, received bool }

// isRetryable is a failure worth another try: the API answered with a rate
// limit, overload or server error (not billed), or the connection failed before
// any byte came back.
func isRetryable(err error, p progress) bool {
	e := apiError(err)
	return e != nil && !p.streamed &&
		(e.Kind == claude.KindRateLimited || e.Kind == claude.KindServer || (e.Kind == claude.KindConnection && !p.received))
}

// brokeOff is a connection that broke after the answer had begun. The call may
// be billed in full, so no other one is made in its place, not by a fallback
// model either.
func brokeOff(err error, p progress) bool {
	e := apiError(err)
	return e != nil && e.Kind == claude.KindConnection && p.received
}

// isHistoryRejection is a 400 the API may give a history it cannot take as
// rebuilt; retrying the same body fails the same way.
func isHistoryRejection(err error) bool {
	e := apiError(err)
	return e != nil && e.Kind == claude.KindInvalidRequest && e.Status == 400 && (e.Topic == "" || e.Topic == claude.TopicWebFetch)
}

// promptFor is the prompt of a model the run moves to, for the turns from here
// on.
func (c *runContext) promptFor(model string) (*promptSnapshot, error) {
	options, err := claude.LoadAssistantOptions(c.ctx, c.userID)
	if err != nil {
		return nil, err
	}
	s := buildPromptSnapshot(model, options)
	s.fromPosition = len(c.raw)
	return s, nil
}

// callWithRetries is one model call with up to len(config.RetryDelays)
// retries; each try is its own reservation. With a fallback model left there is
// one retry at most, then the call goes to that model, unless the answer broke
// off (brokeOff) or part of it is already shown or belongs to a paused turn.
// When the API rejects the web fetch tool, the call is tried once more without
// it. Once per run, a 400 about the history gets one more try with the thinking
// of the turns before the current one left out.
func (c *runContext) callWithRetries(paused []rawMessage, continuation bool) (*claude.Response, error) {
	route := c.route
	startedWith := route.Model()
	prompt := c.snapshot
	withoutFetch := false
	var rejected *claude.APIError
	for retries := 0; ; {
		var seen progress
		declaresFetch := slices.ContainsFunc(prompt.tools, claude.IsWebFetchTool)
		mayDropFetch := declaresFetch && !continuation && !claude.IsWebFetchAccepted()
		turnStart := currentTurnStart(c.raw)
		mayRepair := !c.repaired && holdsThinking(c.raw, prompt.fromPosition, turnStart)
		hydrated, imageCount, err := hydrate(c.ctx, c.userID, append(slices.Clone(c.raw), paused...), c.images, prompt.fromPosition)
		if err != nil {
			return nil, err
		}
		messages, repairs := repairMessages(hydrated, claude.CallableToolNames(prompt.tools))
		if isUnexpectedRepair(repairs) && !c.repairsReported {
			c.repairsReported = true
			report.Message(c.ctx, "A chat history was repaired before the call", report.Warning, report.Job("chat-run"),
				report.Tag("model", route.Model()), report.Extra("repairs", repairs))
		}
		params := withCacheBreakpoints(prompt, messages)
		params.Container = c.container
		c.writer.endText()
		maxTokens, err := outputLimit(c.ctx, c.userID, route.Model(), params, imageCount)
		if err != nil {
			return nil, err
		}
		response, err := claude.Call(c.ctx, claude.CallOptions{
			UserID: c.userID, Feature: config.ChatFeature, Model: route.Model(), ChatConversationID: c.conversationID,
			Params: params, ImageCount: imageCount, MaxTokens: maxTokens, Signal: c.signal,
			ExpectedRejection: func(e *claude.APIError) bool {
				return isPromptTooLong(e) || (mayDropFetch && isWebFetchRejection(e)) || (mayRepair && isHistoryRejection(e))
			},
			Stream: &claude.StreamOptions{Handlers: claude.Handlers{
				OnText: func(delta string) {
					seen.streamed = true
					c.writer.text(delta)
				},
				OnBlock: func(block any) {
					seen.streamed = true
					c.onServerBlock(block)
				},
				OnActivity: func() { seen.received = true },
			}},
		})
		if err != nil {
			if mayDropFetch && !seen.streamed && isWebFetchRejection(err) {
				prompt = withoutWebFetch(route.Model(), prompt, len(c.raw))
				withoutFetch = true
				continue
			}
			if mayRepair && !seen.streamed && isHistoryRejection(err) {
				c.repaired = true
				rejected = apiError(err)
				copied := *prompt
				copied.fromPosition = turnStart
				prompt = &copied
				continue
			}
			movable := !seen.streamed && !continuation && !brokeOff(err, seen)
			waits := isRetryable(err, seen) && retries < len(config.RetryDelays)
			var delay time.Duration
			if waits {
				delay = config.RetryDelays[retries]
			}
			retries++
			asked := 0.0
			if e := apiError(err); e != nil && e.RetryAfterMs != nil {
				asked = *e.RetryAfterMs
			}
			if !waits || (movable && route.HasNext(err) && (retries > 1 || asked > float64(delay.Milliseconds()))) {
				if !movable {
					return nil, err
				}
				model, err := route.Next(err)
				if err != nil {
					return nil, err
				}
				if prompt, err = c.promptFor(model); err != nil {
					return nil, err
				}
				// Only a web tool still waiting for its result needs the container it was called from.
				if !c.asksServerTool() {
					c.container = ""
				}
				retries, withoutFetch, rejected = 0, false, nil
				if err := c.regate(); err != nil {
					return nil, err
				}
				continue
			}
			wait := delay
			if longest := float64(config.MaxRetryAfter.Milliseconds()); min(asked, longest) > float64(delay.Milliseconds()) {
				wait = time.Duration(min(asked, longest) * float64(time.Millisecond))
			}
			if err := sleep(c.signal, wait); err != nil {
				return nil, err
			}
			if err := c.regate(); err != nil {
				return nil, err
			}
			continue
		}
		route.Succeeded()
		if declaresFetch {
			claude.AcceptWebFetch()
		}
		if withoutFetch && claude.RejectWebFetch() {
			report.Message(c.ctx, "The API rejected a chat request with web fetch; web fetch is off until the next restart",
				report.Warning, report.Job("chat-run"), report.Extra("model", route.Model()))
		}
		if rejected != nil {
			options := []report.Option{report.Warning, report.Job("chat-run"), report.Tag("model", route.Model()), report.Extra("repairs", repairs)}
			rejected.Extra().Each(func(key string, value any) { options = append(options, report.Extra(key, value)) })
			report.Message(c.ctx, "The API rejected a rebuilt chat history; it went through without the earlier thinking", options...)
		}
		if prompt != c.snapshot {
			if err := c.replayFrom(prompt, route.Model() != startedWith); err != nil {
				return nil, err
			}
		}
		return response, nil
	}
}

func (c *runContext) asksServerTool() bool {
	for i := len(c.raw) - 1; i >= 0; i-- {
		if c.raw[i].role == "assistant" {
			return hasUnansweredServerTool(c.raw[i].content)
		}
	}
	return false
}

// replayFrom keeps the prompt a call went through with, when it is not the
// stored one: the conversation replays it from here on.
func (c *runContext) replayFrom(prompt *promptSnapshot, switched bool) error {
	model := c.route.Model()
	if err := fenced(c.ctx, c.fence, func(tx *db.Tx) error {
		if err := storePromptSnapshot(c.ctx, tx, c.conversationID, model, prompt); err != nil {
			return err
		}
		if !switched {
			return nil
		}
		_, err := db.Exec(c.ctx, tx, db.F("update chat_runs set ? where id = ?",
			db.UpdateSet(db.ChatRuns, js.NewObject("model", model, "updatedAt", db.Raw("now()"))), c.run.ID))
		return err
	}); err != nil {
		return err
	}
	c.snapshot = prompt
	return nil
}

// loop works until the run ends or pauses; a nil ending is a pause.
func (c *runContext) loop() (*ending, error) {
	maxIterations := app.Config().Claude.MaxIterations
	var paused []rawMessage
	for {
		if len(paused) == 0 && len(danglingToolUses(c.raw)) > 0 {
			waits, err := c.processToolUses()
			if err != nil || waits {
				return nil, err
			}
			continue
		}
		if c.iterations >= maxIterations {
			return &ending{"completed", "iteration_limit"}, nil
		}
		if err := c.regate(); err != nil {
			return nil, err
		}
		response, err := c.callWithRetries(paused, len(paused) > 0)
		if err != nil {
			return nil, err
		}
		if id := response.ContainerID(); id != "" {
			c.container = id
		}
		c.iterations++
		c.writer.endText()
		flushed := c.writer.flush()
		saved := c.saveIterations()
		if flushed != nil {
			return nil, flushed
		}
		if saved != nil {
			return nil, saved
		}

		content := response.Content()
		turn := rawMessage{role: "assistant", content: content}
		unanswered := hasUnansweredServerTool(content)
		stop := response.StopReason()
		if stop == "refusal" {
			return &ending{"failed", "refusal"}, nil
		}
		if stop == "model_context_window_exceeded" {
			return &ending{"failed", "conversation_too_long"}, nil
		}
		// A server tool called beside client tools waits for their results: the
		// turn is kept and the client tools answered, and the API runs the server
		// tool on the next call. Only a turn without client calls is continued as
		// it is.
		callsTools := slices.ContainsFunc(content, func(b any) bool { return blockType(b) == "tool_use" })
		if stop == "pause_turn" || (unanswered && !callsTools && stop != "max_tokens") {
			paused = append(paused, turn)
			continue
		}
		if stop == "max_tokens" {
			if !unanswered && !callsTools {
				if err := c.persistTurns(append(paused, turn)); err != nil {
					return nil, err
				}
			}
			return &ending{"completed", "output_limit"}, nil
		}
		if err := c.persistTurns(append(paused, turn)); err != nil {
			return nil, err
		}
		paused = nil
		if stop == "tool_use" && len(danglingToolUses(c.raw)) > 0 {
			continue
		}
		return &ending{"completed", ""}, nil
	}
}

// persistTurns keeps the turns up to the last one that says something: a last
// turn of only thinking (cut off by max_tokens) is not kept, since a prompt
// rebuild would strip it to an empty turn the API rejects.
func (c *runContext) persistTurns(turns []rawMessage) error {
	end := len(turns)
	for end > 0 && !hasReplayableContent(turns[end-1]) {
		end--
	}
	kept := turns[:end]
	if len(kept) == 0 {
		return nil
	}
	if err := fenced(c.ctx, c.fence, func(tx *db.Tx) error {
		return appendRaw(c.ctx, tx, c.conversationID, &c.run.ID, kept)
	}); err != nil {
		return err
	}
	c.raw = append(c.raw, kept...)
	return nil
}

// endingForFailure is endingForFailure; nil leaves the run alone.
func endingForFailure(ctx context.Context, err error, userID string, stopped stopReason) (*ending, error) {
	var gate *claude.GateError
	if errors.As(err, &gate) {
		return &ending{"failed", gate.Code}, nil
	}
	if errors.Is(err, claude.ErrAborted) {
		switch stopped {
		case "deleted":
			return nil, nil
		case "cancel":
			return &ending{"cancelled", "user_cancelled"}, nil
		}
		if err := claude.AssertGates(ctx, userID); err != nil {
			if errors.As(err, &gate) {
				return &ending{"failed", gate.Code}, nil
			}
			return nil, err
		}
		return &ending{"interrupted", "server_restart"}, nil
	}
	if e := apiError(err); e != nil {
		switch {
		case e.Topic == claude.TopicImagesUnsupported:
			return &ending{"failed", "images_unsupported"}, nil
		case e.Topic == claude.TopicRefusal:
			return &ending{"failed", "refusal"}, nil
		case e.Status == 413 || isPromptTooLong(err):
			return &ending{"failed", "conversation_too_long"}, nil
		}
		return &ending{"failed", "api_error"}, nil
	}
	report.Error(ctx, err, report.Job("chat-run"))
	return &ending{"failed", "internal_error"}, nil
}

// pause hands the run to the user: in one transaction the run turns
// awaiting_confirmation and action_required is written, so a client that sees
// the card can always approve it.
func (c *runContext) pause() error {
	if err := c.writer.flush(); err != nil {
		return err
	}
	if err := app.DB().Tx(c.ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(c.ctx, tx, db.F("select id from chat_conversations where id = ? for update", c.conversationID)); err != nil {
			return err
		}
		n, err := db.Exec(c.ctx, tx, db.F("update chat_runs set ? where id = ? and status = ? and lease_owner = ?",
			db.UpdateSet(db.ChatRuns, js.NewObject("status", "awaiting_confirmation", "leaseOwner", nil, "heartbeatAt", nil,
				"iterations", float64(c.iterations), "updatedAt", db.Raw("now()"))),
			c.run.ID, "running", c.fence.instanceID))
		if err != nil {
			return err
		}
		if n == 0 {
			return errLeaseLost
		}
		if _, err := db.Exec(c.ctx, tx, db.F("update chat_messages set ? where id = ?",
			db.UpdateSet(db.ChatMessages, js.NewObject("parts", c.writer.parts, "updatedAt", db.Raw("now()"))), c.messageID)); err != nil {
			return err
		}
		if c.pending == nil {
			return nil
		}
		if _, err := db.Exec(c.ctx, tx, db.F("update chat_tool_calls set action_status = ? where id = ?", "pending", c.pending.callID)); err != nil {
			return err
		}
		_, err = appendEvents(c.ctx, tx, c.conversationID, []event{c.pending.event})
		return err
	}); err != nil {
		return err
	}
	notifyConversation(c.conversationID)
	return nil
}

// executeRun is executeChatRun: it works on a queued run until it finishes or
// pauses for a confirmation. abort is cancelled for a cancel, a closed gate or
// the deletion of the conversation, and stopped says which.
func executeRun(abort context.Context, runID, instanceID string, stopped func() stopReason) error {
	ctx := context.Background()
	run, err := claimRun(ctx, runID, instanceID)
	if err != nil || run == nil {
		return err
	}
	signal, cancel := context.WithCancel(abort)
	defer cancel()
	var lost atomic.Bool
	beating, stopBeating := context.WithCancel(ctx)
	defer stopBeating()
	go func() {
		defer recoverJob(ctx, "chat-heartbeat")
		ticker := time.NewTicker(config.ChatHeartbeatInterval)
		defer ticker.Stop()
		for {
			select {
			case <-beating.Done():
				return
			case <-ticker.C:
			}
			alive, err := heartbeat(ctx, run.ID, instanceID)
			if err != nil {
				report.Error(ctx, err, report.Job("chat-heartbeat"))
			} else if !alive {
				lost.Store(true)
				cancel()
			}
		}
	}()

	var c *runContext
	defer func() {
		if c != nil {
			c.writer.close()
		}
	}()
	err = func() (err error) {
		defer func() {
			if v := recover(); v != nil {
				err = report.Panicked(v)
			}
		}()
		conversation, err := conversationByID(ctx, app.DB(), run.UserID, run.ConversationID)
		if err != nil || conversation == nil {
			return err
		}
		models, ownerLocale, err := loadModelsAndLocale(ctx, run.UserID)
		if err != nil {
			return err
		}
		raw, err := loadRaw(ctx, app.DB(), run.ConversationID)
		if err != nil {
			return err
		}
		photos := slices.ContainsFunc(raw, func(m rawMessage) bool { return slices.ContainsFunc(m.content, isStoredImage) })
		route, err := claude.NewModelRoute(models, config.ChatFeature, photos)
		if err != nil {
			return err
		}
		sent, err := db.One[struct {
			Context any `db:"context"`
		}](ctx, app.DB(), db.F("select context from chat_messages where id = ?", run.UserMessageID))
		if err != nil {
			return err
		}
		locale := ownerLocale
		if sent != nil {
			if text, ok := object(sent.Context).Get("locale").(string); ok {
				locale = text
			}
		}
		f := fence{run.ConversationID, run.ID, instanceID}
		messageID, parts, err := startMessage(ctx, run, f, route.Model())
		if err != nil {
			return err
		}
		snapshot, err := ensurePromptSnapshot(ctx, conversation, route.Model(), len(raw))
		if err != nil {
			return err
		}
		unconfirmed, err := countUnconfirmedWrites(ctx, run.ID)
		if err != nil {
			return err
		}
		c = &runContext{
			ctx: ctx, signal: signal, run: run, fence: f,
			userID: run.UserID, conversationID: run.ConversationID, messageID: messageID,
			locale: actions.ToLocale(locale), route: route, snapshot: snapshot, raw: raw,
			images: map[string]*string{}, iterations: run.Iterations, changes: actions.ParseChanges(run.Changes),
			unconfirmedWrites: unconfirmed, serverTools: map[string]serverTool{},
			writer: &eventWriter{ctx: ctx, fence: f, messageID: messageID, parts: parts, textPart: -1},
		}
		end, err := c.loop()
		if err != nil {
			return err
		}
		if end == nil {
			return c.pause()
		}
		if err := c.writer.flush(); err != nil {
			return err
		}
		_, err = finalizeRun(ctx, run.ID, finalizeOptions{ending: *end, instanceID: instanceID})
		return err
	}()
	if err == nil || errors.Is(err, errLeaseLost) || lost.Load() {
		return nil
	}
	end, err := endingForFailure(ctx, err, run.UserID, stopped())
	if err != nil || end == nil {
		return err
	}
	if c != nil {
		if err := c.writer.flush(); err != nil {
			if errors.Is(err, errLeaseLost) {
				return nil
			}
			report.Error(ctx, err, report.Job("chat-run"))
		}
	}
	_, err = finalizeRun(ctx, run.ID, finalizeOptions{ending: *end, instanceID: instanceID})
	return err
}
