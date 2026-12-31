package tasks

import (
	"context"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
)

var retryDelaysMinutes = []int{1, 5}

func retryAt(failures int) time.Time {
	minutes := retryDelaysMinutes[min(failures, len(retryDelaysMinutes)-1)]
	return clock.Now().Add(time.Duration(minutes) * time.Minute)
}

var dismissReasons = map[string]string{
	"claude_error":      "claude_task_reason_failed",
	"claude_refused":    "claude_task_reason_refused",
	"claude_incomplete": "claude_task_reason_incomplete",
	"claude_stopped":    "claude_task_reason_stopped",
}

// outcome is OutcomeContext: what ending a run of a task needs.
type outcome struct {
	fence          Fence
	userID, taskID string
	locale         *string
}

func (o *outcome) text(key string, pairs ...string) string {
	return messages.Text(messages.Locale(o.locale), key, pairs...)
}

func (o *outcome) dismissInTx(ctx context.Context, tx db.Q, reason string, failureCode, failureDetail any) (string, error) {
	logged, err := listLoggedLedger(ctx, tx, o.taskID, o.userID)
	if err != nil {
		return "", err
	}
	text := reason
	var ids []string
	if len(logged) > 0 {
		summaries := make([]string, len(logged))
		for i, row := range logged {
			summaries[i] = row.Summary
			ids = append(ids, row.EntryID)
		}
		text = reason + " " + o.text("claude_task_partial_suffix", "items", strings.Join(summaries, ", "))
	}
	task, err := aitasks.DismissByAgent(ctx, o.userID, o.taskID, text, "claude",
		aitasks.DismissOptions{OnlyIfPending: true, Tx: tx, CreatedEntryIDs: ids})
	if err != nil {
		return "", err
	}
	if task == nil {
		return outcomeSuperseded, o.supersedeInTx(ctx, tx)
	}
	return outcomeDismissed, transitionFenced(ctx, tx, o.fence, js.NewObject("state", "dismissed", "proposal", nil,
		"failureCode", failureCode, "failureDetail", failureDetail))
}

func (o *outcome) supersedeInTx(ctx context.Context, tx db.Q) error {
	return transitionFenced(ctx, tx, o.fence, js.NewObject("state", "superseded", "proposal", nil))
}

func (o *outcome) fenced(ctx context.Context, fn func(tx *db.Tx) (string, error)) (result string, err error) {
	err = withFence(ctx, o.fence, func(tx *db.Tx) error {
		result, err = fn(tx)
		return err
	})
	return result, err
}

func (o *outcome) dismiss(ctx context.Context, code string, detail any) error {
	_, err := o.fenced(ctx, func(tx *db.Tx) (string, error) {
		return o.dismissInTx(ctx, tx, o.text(dismissReasons[code]), code, detail)
	})
	return err
}

// dismissUnreadablePhotos ends a task whose photos the model of the user's AI
// tasks cannot read.
func (o *outcome) dismissUnreadablePhotos(ctx context.Context) error {
	_, err := o.fenced(ctx, func(tx *db.Tx) (string, error) {
		return o.dismissInTx(ctx, tx, o.text("claude_task_reason_photos_unsupported"), "claude_error", "images_unsupported")
	})
	return err
}

func (o *outcome) dismissByModel(ctx context.Context, reason string) (string, error) {
	return o.fenced(ctx, func(tx *db.Tx) (string, error) {
		return o.dismissInTx(ctx, tx, reason, nil, nil)
	})
}

func (o *outcome) completeByModel(ctx context.Context, mode, summary string) (string, error) {
	return o.fenced(ctx, func(tx *db.Tx) (string, error) {
		if mode == modeAutoLog {
			logged, err := listLoggedLedger(ctx, tx, o.taskID, o.userID)
			if err != nil {
				return "", err
			}
			if len(logged) == 0 {
				return o.dismissInTx(ctx, tx, summary, nil, nil)
			}
			ids := make([]string, len(logged))
			for i, row := range logged {
				ids[i] = row.EntryID
			}
			done, err := aitasks.CompleteBy(ctx, tx, o.userID, o.taskID, summary, ids, "claude")
			if err != nil {
				return "", err
			}
			if done == nil {
				return outcomeSuperseded, o.supersedeInTx(ctx, tx)
			}
			return outcomeCompleted, transitionFenced(ctx, tx, o.fence, js.NewObject("state", "succeeded"))
		}

		proposal, err := loadProposal(ctx, tx, o.taskID)
		if err != nil {
			return "", err
		}
		if len(proposalItems(proposal)) == 0 {
			return o.dismissInTx(ctx, tx, summary, nil, nil)
		}
		pending, err := db.One[string](ctx, tx, db.F("select id from ai_tasks where id = ? and user_id = ? and status = ?",
			o.taskID, o.userID, "pending"))
		if err != nil {
			return "", err
		}
		if pending == nil {
			return outcomeSuperseded, o.supersedeInTx(ctx, tx)
		}
		return outcomeProposed, transitionFenced(ctx, tx, o.fence,
			js.NewObject("state", "proposed", "proposal", proposal.Set("summary", summary)))
	})
}

func (o *outcome) transition(ctx context.Context, patch *js.Object) error {
	return withFence(ctx, o.fence, func(tx *db.Tx) error {
		return transitionFenced(ctx, tx, o.fence, patch)
	})
}

func (o *outcome) block(ctx context.Context, code string, requiredUSD *float64) error {
	var detail any
	if requiredUSD != nil {
		detail = js.NumberString(*requiredUSD)
	}
	return o.transition(ctx, js.NewObject("state", "blocked", "failureCode", code, "failureDetail", detail, "proposal", nil))
}

func (o *outcome) supersede(ctx context.Context) error {
	return withFence(ctx, o.fence, func(tx *db.Tx) error { return o.supersedeInTx(ctx, tx) })
}

func (o *outcome) retryOrDismiss(ctx context.Context, failures int, detail string) error {
	if failures+1 >= maxFailures {
		return o.dismiss(ctx, "claude_error", detail)
	}
	return o.transition(ctx, js.NewObject("state", "retry_wait", "failures", failures+1,
		"nextAttemptAt", retryAt(failures), "failureDetail", detail, "proposal", nil))
}

func (o *outcome) hasLoggedEntries(ctx context.Context, mode string) (bool, error) {
	if mode != modeAutoLog {
		return false, nil
	}
	var logged []ledgerLine
	err := withFence(ctx, o.fence, func(tx *db.Tx) (err error) {
		logged, err = listLoggedLedger(ctx, tx, o.taskID, o.userID)
		return err
	})
	return len(logged) > 0, err
}

func (o *outcome) stopOrBlock(ctx context.Context, mode string, gate *claude.GateError) error {
	logged, err := o.hasLoggedEntries(ctx, mode)
	if err != nil {
		return err
	}
	if logged {
		return o.dismiss(ctx, "claude_stopped", gate.Code)
	}
	return o.block(ctx, gate.Code, gate.RequiredUSD)
}

func (o *outcome) supersedeOrStop(ctx context.Context, mode string) error {
	logged, err := o.hasLoggedEntries(ctx, mode)
	if err != nil {
		return err
	}
	if logged {
		return o.dismiss(ctx, "claude_stopped", "processor_changed")
	}
	return o.supersede(ctx)
}

func (o *outcome) requeue(ctx context.Context) error {
	return o.transition(ctx, js.NewObject("state", "queued", "proposal", nil))
}
