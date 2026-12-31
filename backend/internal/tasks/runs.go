package tasks

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const maxFailures = 3

const leaseUntil = "now() + interval '3 minutes'"

func ensureRun(ctx context.Context, userID, taskID string) error {
	_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.ClaudeTaskRuns, js.NewObject("taskId", taskID, "userId", userID)).
		Append(db.Raw("on conflict do nothing")))
	return err
}

func loadRun(ctx context.Context, taskID string, q db.Q) (*run, error) {
	return db.One[run](ctx, q, db.F("select ? from claude_task_runs where task_id = ?",
		db.ClaudeTaskRuns.Columns(""), taskID))
}

func listRunsByTaskIDs(ctx context.Context, taskIDs []string) ([]run, error) {
	if len(taskIDs) == 0 {
		return nil, nil
	}
	return db.All[run](ctx, app.DB(), db.F("select ? from claude_task_runs where ?",
		db.ClaudeTaskRuns.Columns(""), db.In(db.Raw("task_id"), taskIDs)))
}

const processorIsClaude = `select 1 from user_preferences where user_preferences.user_id = claude_task_runs.user_id and user_preferences.ai_task_processor = 'claude'`

func claimRun(ctx context.Context, taskID, instance string) (*run, error) {
	set := js.NewObject(
		"state", "running",
		"attempt", db.Raw("claude_task_runs.attempt + 1"),
		"leaseOwner", instance,
		"leaseExpiresAt", db.Raw(leaseUntil),
		"nextAttemptAt", nil,
		"mode", db.Raw("(SELECT CASE WHEN p.ai_task_auto_log THEN 'auto_log' ELSE 'review' END FROM user_preferences p WHERE p.user_id = claude_task_runs.user_id)"),
		"failures", db.Raw("claude_task_runs.failures + CASE WHEN claude_task_runs.state = 'running' THEN 1 ELSE 0 END"),
		"proposal", nil,
		"updatedAt", db.Raw("now()"),
	)
	return db.One[run](ctx, app.DB(), db.F(`update claude_task_runs set ? where claude_task_runs.task_id = ?
		and (claude_task_runs.state in ('queued', 'blocked', 'superseded')
			or (claude_task_runs.state = 'retry_wait' and claude_task_runs.next_attempt_at <= now())
			or (claude_task_runs.state = 'running' and claude_task_runs.lease_expires_at < now()))
		and exists (`+processorIsClaude+`) ?`,
		db.UpdateSet(db.ClaudeTaskRuns, set), taskID, db.ClaudeTaskRuns.Returning()))
}

func supersedeIfProcessorChanged(ctx context.Context, taskID string) error {
	set := js.NewObject("state", "superseded", "leaseOwner", nil, "leaseExpiresAt", nil, "updatedAt", db.Raw("now()"))
	_, err := db.Exec(ctx, app.DB(), db.F(`update claude_task_runs set ? where claude_task_runs.task_id = ?
		and (claude_task_runs.state in ('queued', 'blocked', 'retry_wait')
			or (claude_task_runs.state = 'running' and claude_task_runs.lease_expires_at < now()))
		and not exists (`+processorIsClaude+`)`,
		db.UpdateSet(db.ClaudeTaskRuns, set), taskID))
	return err
}

// fenceWhere matches the row of a run or a correction that the fence still holds.
func fenceWhere(fence Fence) db.Frag {
	return db.F("task_id = ? and lease_owner = ? and attempt = ?", fence.TaskID, fence.Instance, fence.Attempt)
}

func heartbeat(ctx context.Context, fence Fence) (bool, error) {
	table := db.ClaudeTaskRuns
	if fence.Kind == correctionKind {
		table = db.ClaudeTaskCorrections
	}
	set := js.NewObject("leaseExpiresAt", db.Raw(leaseUntil), "updatedAt", db.Raw("now()"))
	rows, err := db.Exec(ctx, app.DB(), db.F("update ? set ? where ?",
		db.Raw(table.Name), db.UpdateSet(table, set), fenceWhere(fence)))
	return rows > 0, err
}

// withFence runs fn in a transaction that holds the task and the run row, and
// fails with claude.ErrLeaseLost when the fence no longer holds. The order is
// that of accepting a proposal and posting a reply.
func withFence(ctx context.Context, fence Fence, fn func(tx *db.Tx) error) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.F("select 1 from ai_tasks where id = ? for update", fence.TaskID)); err != nil {
			return err
		}
		table := "claude_task_runs"
		if fence.Kind == correctionKind {
			table = "claude_task_corrections"
		}
		held, err := db.All[int](ctx, tx, db.F("select 1 from ? where ? for update", db.Raw(table), fenceWhere(fence)))
		if err != nil {
			return err
		}
		if len(held) == 0 {
			return claude.ErrLeaseLost
		}
		return fn(tx)
	})
}

// transition writes a patch to the row the fence holds; a state other than
// running gives the lease up.
func transition(ctx context.Context, tx db.Q, table *db.Table, fence Fence, patch *js.Object) error {
	set := patch.Clone()
	if state, ok := patch.Get("state").(string); ok && state != "running" {
		set.Set("leaseOwner", nil).Set("leaseExpiresAt", nil)
	}
	set.Set("updatedAt", db.Raw("now()"))
	rows, err := db.Exec(ctx, tx, db.F("update ? set ? where ?", db.Raw(table.Name), db.UpdateSet(table, set), fenceWhere(fence)))
	if err == nil && rows == 0 {
		return claude.ErrLeaseLost
	}
	return err
}

func transitionFenced(ctx context.Context, tx db.Q, fence Fence, patch *js.Object) error {
	return transition(ctx, tx, db.ClaudeTaskRuns, fence, patch)
}

// ledgerGetOrCreate gives a logged item its entry id, the same one for every
// attempt while that entry exists.
func ledgerGetOrCreate(ctx context.Context, tx db.Q, fence Fence, key, summary string) (entryID string, created bool, err error) {
	inserted, err := db.One[string](ctx, tx, db.InsertInto(db.ClaudeTaskLedger, js.NewObject(
		"taskId", fence.TaskID, "key", key, "entryId", auth.NewUUID(), "summary", summary)).
		Append(db.Raw("on conflict do nothing returning entry_id")))
	if err != nil {
		return "", false, err
	}
	if inserted != nil {
		return *inserted, true, nil
	}
	existing, err := db.One[struct {
		EntryID string  `db:"entry_id"`
		Present *string `db:"present"`
	}](ctx, tx, db.F(`select claude_task_ledger.entry_id, food_entries.id as present from claude_task_ledger
		left join food_entries on food_entries.id = claude_task_ledger.entry_id
		where claude_task_ledger.task_id = ? and claude_task_ledger.key = ?`, fence.TaskID, key))
	if err != nil {
		return "", false, err
	}
	if existing == nil {
		return "", false, errors.New("Ledger row vanished")
	}
	if existing.Present != nil {
		return existing.EntryID, false, nil
	}
	// The entry this key logged is gone (deleted by the user), so the key is free again.
	entryID = auth.NewUUID()
	_, err = db.Exec(ctx, tx, db.F("update claude_task_ledger set ? where task_id = ? and key = ?",
		db.UpdateSet(db.ClaudeTaskLedger, js.NewObject("entryId", entryID, "summary", summary, "createdAt", db.Raw("now()"))),
		fence.TaskID, key))
	return entryID, true, err
}

type ledgerLine struct {
	EntryID string `db:"entry_id"`
	Summary string `db:"summary"`
}

// listLoggedLedger is what the runs of a task logged and the user still has.
func listLoggedLedger(ctx context.Context, q db.Q, taskID, userID string) ([]ledgerLine, error) {
	return db.All[ledgerLine](ctx, q, db.F(`select claude_task_ledger.entry_id, claude_task_ledger.summary from claude_task_ledger
		inner join food_entries on (food_entries.id = claude_task_ledger.entry_id and food_entries.user_id = ?)
		where claude_task_ledger.task_id = ? order by claude_task_ledger.created_at`, userID, taskID))
}
