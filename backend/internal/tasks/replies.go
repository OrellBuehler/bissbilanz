package tasks

import (
	"context"
	"math"
	"slices"
	"strconv"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	maxRepliesPerTask = 5
	maxRepliesPerDay  = 20
	// Failed corrections do not use up a task's replies, so a task that keeps
	// failing is paused for the rest of the window instead.
	maxFailedCorrectionsPerDay = 3
	replyWindowLength          = 24 * time.Hour
)

var publicCorrectionStates = map[string]string{
	"queued": "queued", "running": "running", "retry_wait": "retrying", "succeeded": "idle", "failed": "failed",
}

var replyRefusals = map[string]struct {
	status  int
	message string
}{
	"not_processed_by_server": {409, "Only tasks Claude processed on the server take replies"},
	"not_completed":           {409, "Only completed tasks take replies"},
	"correction_in_flight":    {409, "Claude is still working on the previous reply"},
	"reply_limit_reached":     {409, "A task takes at most " + strconv.Itoa(maxRepliesPerTask) + " replies"},
	"failed_too_often": {429, "Corrections of this task failed " + strconv.Itoa(maxFailedCorrectionsPerDay) +
		" times in the last 24 hours"},
	"processor_unavailable": {403, "Claude is not available for this account right now"},
	"budget_exhausted":      {403, "Claude's budget is used up for this month"},
	"rate_limited":          {429, "At most " + strconv.Itoa(maxRepliesPerDay) + " replies per day"},
	"task_not_found":        {404, "AI task not found"},
}

// ReplyRejected is ReplyRejectedError.
type ReplyRejected struct {
	Code    string
	Status  int
	Message string
	// RetryAfter is in seconds, 0 for none.
	RetryAfter int
}

func (e *ReplyRejected) Error() string { return e.Message }

func rejected(code string, retryAfter int) error {
	refusal := replyRefusals[code]
	return &ReplyRejected{code, refusal.status, refusal.message, retryAfter}
}

func gateReason(gate claude.GateState) string {
	switch {
	case gate.Available:
		return ""
	case gate.BlockedBy == claude.UserBudgetExhausted || gate.BlockedBy == claude.GlobalBudgetExhausted:
		return "budget_exhausted"
	}
	return "processor_unavailable"
}

type replyWindow struct {
	Count  int        `db:"count"`
	Oldest *time.Time `db:"oldest"`
}

func windowStart() time.Time { return clock.Now().Add(-replyWindowLength) }

func userWindow(ctx context.Context, q db.Q, userID string) (replyWindow, error) {
	row, err := db.One[replyWindow](ctx, q, db.F(`select count(*) as count, min(created_at) as oldest from claude_task_messages
		where user_id = ? and role = ? and created_at > ?`, userID, "user", windowStart()))
	if row == nil {
		return replyWindow{}, err
	}
	return *row, err
}

func failureWindow(ctx context.Context, q db.Q, taskID string) (replyWindow, error) {
	row, err := db.One[replyWindow](ctx, q, db.F(`select count(*) as count, min(created_at) as oldest from claude_task_messages
		where task_id = ? and role = ? and outcome = ? and created_at > ?`, taskID, "assistant", "failed", windowStart()))
	if row == nil {
		return replyWindow{}, err
	}
	return *row, err
}

func (w replyWindow) retryAfter() int {
	if w.Oldest == nil {
		return 60
	}
	left := js.Millis(*w.Oldest) + float64(replyWindowLength.Milliseconds()) - js.Millis(clock.Now())
	return int(max(1, math.Ceil(left/1000)))
}

type replyFacts struct {
	processedBy     *string
	status          string
	correctionState *string
	// Replies Claude answered; a reply whose correction failed does not count.
	answeredReplies int
	failures        replyWindow
	gate            string
	window          replyWindow
}

// blockedReason says why the user cannot reply right now, in the order the
// endpoint checks it; "" when they can.
func (f replyFacts) blockedReason() string {
	switch {
	case f.processedBy == nil || *f.processedBy != "claude":
		return "not_processed_by_server"
	case f.status != "completed":
		return "not_completed"
	case f.correctionState != nil && slices.Contains(inFlightCorrectionStates, *f.correctionState):
		return "correction_in_flight"
	case f.answeredReplies >= maxRepliesPerTask:
		return "reply_limit_reached"
	case f.failures.Count >= maxFailedCorrectionsPerDay:
		return "failed_too_often"
	case f.gate != "":
		return f.gate
	case f.window.Count >= maxRepliesPerDay:
		return "rate_limited"
	}
	return ""
}

func gateFor(ctx context.Context, userID string) string {
	state, err := claude.GateStateOf(ctx, userID)
	if err != nil {
		report.Error(ctx, err, report.Job("claude-reply-gate"))
		return "processor_unavailable"
	}
	return gateReason(state)
}

// PostReply is postTaskReply: it adds the user's reply to the thread and queues
// the correction that answers it. The task row is locked first, like a
// correction's own writes, so two replies at once cannot both find the task idle.
func PostReply(ctx context.Context, userID, taskID, text string) (*db.AITasksRow, error) {
	state, err := claude.GateStateOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	gate := gateReason(state)
	var task *db.AITasksRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		task, err = db.One[db.AITasksRow](ctx, tx, db.F("select ? from ai_tasks where id = ? and user_id = ? for update",
			db.AITasks.Columns(""), taskID, userID))
		if err != nil {
			return err
		}
		if task == nil {
			return rejected("task_not_found", 0)
		}
		correctionState, err := db.One[string](ctx, tx, db.F("select state from claude_task_corrections where task_id = ? for update", taskID))
		if err != nil {
			return err
		}
		answered, err := db.One[int](ctx, tx, db.F("select count(*) from claude_task_messages where task_id = ? and role = ? and outcome <> ?",
			taskID, "assistant", "failed"))
		if err != nil {
			return err
		}
		window, err := userWindow(ctx, tx, userID)
		if err != nil {
			return err
		}
		failures, err := failureWindow(ctx, tx, taskID)
		if err != nil {
			return err
		}
		facts := replyFacts{processedBy: task.ProcessedBy, status: task.Status, correctionState: correctionState,
			answeredReplies: *answered, failures: failures, gate: gate, window: window}
		switch reason := facts.blockedReason(); reason {
		case "":
		case "rate_limited":
			return rejected(reason, window.retryAfter())
		case "failed_too_often":
			return rejected(reason, failures.retryAfter())
		default:
			return rejected(reason, 0)
		}

		message, err := db.One[string](ctx, tx, db.InsertInto(db.ClaudeTaskMessages, js.NewObject(
			"taskId", taskID, "userId", userID, "role", "user", "text", text)).Append(db.Raw("returning id")))
		if err != nil {
			return err
		}
		reset := func() *js.Object {
			return js.NewObject("messageId", *message, "state", "queued", "failures", 0, "nextAttemptAt", nil,
				"failureCode", nil, "failureDetail", nil, "leaseOwner", nil, "leaseExpiresAt", nil, "updatedAt", db.Raw("now()"))
		}
		insert := js.NewObject("taskId", taskID, "userId", userID)
		insert.Assign(reset())
		_, err = db.Exec(ctx, tx, db.InsertInto(db.ClaudeTaskCorrections, insert).
			Append(db.F("on conflict (task_id) do update set ?", db.UpdateSet(db.ClaudeTaskCorrections, reset()))))
		return err
	})
	if err != nil {
		return nil, err
	}
	wakeCorrection(taskID, userID)
	return task, nil
}

type threadTask struct {
	id, userID, status string
	processedBy        *string
}

// loadThreads is loadClaudeThreads: the thread of every task Claude resolved,
// keyed by task id. A completed task always has one; another status only when a
// conversation exists already.
func loadThreads(ctx context.Context, tasks []threadTask) (map[string]*js.Object, error) {
	threads := map[string]*js.Object{}
	var ids []string
	var claudeTasks []threadTask
	for _, task := range tasks {
		if task.processedBy != nil && *task.processedBy == "claude" {
			claudeTasks = append(claudeTasks, task)
			ids = append(ids, task.id)
		}
	}
	if len(claudeTasks) == 0 {
		return threads, nil
	}
	messages, err := db.All[db.ClaudeTaskMessagesRow](ctx, app.DB(), db.F(
		"select ? from claude_task_messages where ? order by created_at asc, id asc",
		db.ClaudeTaskMessages.Columns(""), db.In(db.Raw("task_id"), ids)))
	if err != nil {
		return nil, err
	}
	rows, err := db.All[struct {
		TaskID string `db:"task_id"`
		State  string `db:"state"`
	}](ctx, app.DB(), db.F("select task_id, state from claude_task_corrections where ?", db.In(db.Raw("task_id"), ids)))
	if err != nil {
		return nil, err
	}
	states := map[string]*string{}
	for _, row := range rows {
		states[row.TaskID] = &row.State
	}
	type facts struct {
		gate   string
		window replyWindow
	}
	users := map[string]facts{}
	for _, task := range claudeTasks {
		if _, ok := users[task.userID]; ok {
			continue
		}
		gate := gateFor(ctx, task.userID)
		window, err := userWindow(ctx, app.DB(), task.userID)
		if err != nil {
			return nil, err
		}
		users[task.userID] = facts{gate, window}
	}

	for _, task := range claudeTasks {
		var own []db.ClaudeTaskMessagesRow
		for _, message := range messages {
			if message.TaskID == task.id {
				own = append(own, message)
			}
		}
		if task.status != "completed" && len(own) == 0 {
			continue
		}
		state := states[task.id]
		answered, unread := 0, 0
		var failures replyWindow
		since := windowStart()
		shown := []any{}
		for _, message := range own {
			failed := message.Outcome != nil && *message.Outcome == "failed"
			if message.Role == "assistant" && !failed {
				answered++
			}
			if failed && message.CreatedAt.After(since) {
				if failures.Count == 0 {
					at := message.CreatedAt
					failures.Oldest = &at
				}
				failures.Count++
			}
			isUnread := message.Role == "assistant" && message.ReadAt == nil
			if isUnread {
				unread++
			}
			shown = append(shown, js.NewObject("id", message.ID, "role", message.Role, "text", message.Text,
				"outcome", message.Outcome, "createdAt", js.ISOString(message.CreatedAt), "unread", isUnread))
		}
		inFlight := 0
		correctionState := "idle"
		if state != nil {
			if slices.Contains(inFlightCorrectionStates, *state) {
				inFlight = 1
			}
			correctionState = publicCorrectionStates[*state]
		}
		user := users[task.userID]
		reason := replyFacts{processedBy: task.processedBy, status: task.status, correctionState: state,
			answeredReplies: answered, failures: failures, gate: user.gate, window: user.window}.blockedReason()
		var why any
		if reason != "" {
			why = reason
		}
		threads[task.id] = js.NewObject("messages", shown, "correctionState", correctionState,
			"canReply", reason == "", "replyBlockedReason", why,
			"repliesRemaining", max(0, maxRepliesPerTask-answered-inFlight), "unreadReplies", unread)
	}
	return threads, nil
}

// MarkRepliesRead is markRepliesRead: by id, never by task, so an answer that
// arrived after the client's last read stays unread until it is shown.
func MarkRepliesRead(ctx context.Context, userID string, messageIDs []string) (int, error) {
	if len(messageIDs) == 0 {
		return 0, nil
	}
	updated, err := db.Exec(ctx, app.DB(), db.F("update claude_task_messages set ? where user_id = ? and role = ? and read_at is null and ?",
		db.UpdateSet(db.ClaudeTaskMessages, js.NewObject("readAt", clock.Now())), userID, "assistant", db.In(db.Raw("id"), messageIDs)))
	return int(updated), err
}
