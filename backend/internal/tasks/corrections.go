package tasks

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
)

var inFlightCorrectionStates = []string{"queued", "running", "retry_wait"}

var correctionFailureKeys = map[string]string{
	"not_configured":          "claude_reply_failed_unavailable",
	"disabled":                "claude_reply_failed_unavailable",
	"no_access":               "claude_reply_failed_unavailable",
	"user_budget_exhausted":   "claude_reply_failed_budget",
	"global_budget_exhausted": "claude_reply_failed_budget",
	"claude_refused":          "claude_reply_failed_refused",
	"claude_incomplete":       "claude_reply_failed_incomplete",
	"task_changed":            "claude_reply_failed_task_changed",
	"claude_error":            "claude_reply_failed",
}

func correctionFailureText(code string, locale *string) string {
	return messages.Text(messages.Locale(locale), correctionFailureKeys[code])
}

type correctionRow = db.ClaudeTaskCorrectionsRow

func claimCorrection(ctx context.Context, taskID, instance string) (*correctionRow, error) {
	set := js.NewObject(
		"state", "running",
		"attempt", db.Raw("claude_task_corrections.attempt + 1"),
		"leaseOwner", instance,
		"leaseExpiresAt", db.Raw(leaseUntil),
		"nextAttemptAt", nil,
		"failures", db.Raw("claude_task_corrections.failures + CASE WHEN claude_task_corrections.state = 'running' THEN 1 ELSE 0 END"),
		"updatedAt", db.Raw("now()"),
	)
	return db.One[correctionRow](ctx, app.DB(), db.F(`update claude_task_corrections set ? where claude_task_corrections.task_id = ?
		and (claude_task_corrections.state = 'queued'
			or (claude_task_corrections.state = 'retry_wait' and claude_task_corrections.next_attempt_at <= now())
			or (claude_task_corrections.state = 'running' and claude_task_corrections.lease_expires_at < now())) ?`,
		db.UpdateSet(db.ClaudeTaskCorrections, set), taskID, db.ClaudeTaskCorrections.Returning()))
}

func transitionCorrection(ctx context.Context, tx db.Q, fence Fence, patch *js.Object) error {
	return transition(ctx, tx, db.ClaudeTaskCorrections, fence, patch)
}

// addAssistantMessage writes Claude's answer into the thread. The task row is
// left alone: its updatedAt is the clients' last-write-wins clock.
func addAssistantMessage(ctx context.Context, tx db.Q, taskID, userID, text, outcome string) error {
	_, err := db.Exec(ctx, tx, db.InsertInto(db.ClaudeTaskMessages, js.NewObject(
		"taskId", taskID, "userId", userID, "role", "assistant", "text", text, "outcome", outcome)))
	return err
}

// correction is CorrectionContext.
type correction struct {
	fence          Fence
	userID, taskID string
	locale         *string
}

// fail ends a correction that did not work. Its changes were only staged, so the
// diary is as the user left it; the thread says so.
func (c *correction) fail(ctx context.Context, code string, detail any, text string) error {
	if text == "" {
		text = correctionFailureText(code, c.locale)
	}
	return withFence(ctx, c.fence, func(tx *db.Tx) error {
		if err := addAssistantMessage(ctx, tx, c.taskID, c.userID, text, "failed"); err != nil {
			return err
		}
		return transitionCorrection(ctx, tx, c.fence, js.NewObject("state", "failed", "failureCode", code, "failureDetail", detail))
	})
}

func (c *correction) retryOrFail(ctx context.Context, failures int, detail string) error {
	if failures+1 >= maxFailures {
		return c.fail(ctx, "claude_error", detail, "")
	}
	return withFence(ctx, c.fence, func(tx *db.Tx) error {
		return transitionCorrection(ctx, tx, c.fence, js.NewObject("state", "retry_wait", "failures", failures+1,
			"nextAttemptAt", retryAt(failures), "failureDetail", detail))
	})
}

func (c *correction) requeue(ctx context.Context) error {
	return withFence(ctx, c.fence, func(tx *db.Tx) error {
		return transitionCorrection(ctx, tx, c.fence, js.NewObject("state", "queued"))
	})
}

// failCorrectionsWithoutProcessor ends the corrections no worker will ever run.
func failCorrectionsWithoutProcessor(ctx context.Context) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		type owned struct {
			TaskID string `db:"task_id"`
			UserID string `db:"user_id"`
		}
		set := js.NewObject("state", "failed", "failureCode", "not_configured", "failureDetail", nil,
			"leaseOwner", nil, "leaseExpiresAt", nil, "nextAttemptAt", nil, "updatedAt", db.Raw("now()"))
		stranded, err := db.All[owned](ctx, tx, db.F("update claude_task_corrections set ? where ? returning task_id, user_id",
			db.UpdateSet(db.ClaudeTaskCorrections, set), db.In(db.Raw("state"), inFlightCorrectionStates)))
		if err != nil || len(stranded) == 0 {
			return err
		}
		var userIDs []string
		for _, row := range stranded {
			if !slices.Contains(userIDs, row.UserID) {
				userIDs = append(userIDs, row.UserID)
			}
		}
		owners, err := db.All[struct {
			ID     string  `db:"id"`
			Locale *string `db:"locale"`
		}](ctx, tx, db.F("select id, locale from users where ?", db.In(db.Raw("id"), userIDs)))
		if err != nil {
			return err
		}
		locales := map[string]*string{}
		for _, owner := range owners {
			locales[owner.ID] = owner.Locale
		}
		rows := make([]*js.Object, len(stranded))
		for i, row := range stranded {
			rows[i] = js.NewObject("taskId", row.TaskID, "userId", row.UserID, "role", "assistant",
				"text", correctionFailureText("not_configured", locales[row.UserID]), "outcome", "failed")
		}
		_, err = db.Exec(ctx, tx, db.InsertInto(db.ClaudeTaskMessages, rows...))
		return err
	})
}

func correctionPhotosUnsupportedText(locale *string) string {
	return messages.Text(messages.Locale(locale), "claude_reply_failed_photos_unsupported")
}
