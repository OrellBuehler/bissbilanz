package tasks

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	maxConcurrency = 2
	sweepInterval  = 2 * time.Minute
	sweepLimit     = 50
)

var instanceID = sync.OnceValue(auth.NewUUID)

// job is a task's first run, or a correction a reply on the completed task
// started.
type job struct {
	taskID, userID string
	correction     bool
}

func (j job) key() string { return when(j.correction, "correction", "run") + ":" + j.taskID }

type running struct {
	userID string
	cancel context.CancelFunc
}

var worker = struct {
	sync.Mutex
	queue       []job
	queued      map[string]bool
	activeUsers map[string]bool
	running     map[string]running
	started     bool
}{queued: map[string]bool{}, activeUsers: map[string]bool{}, running: map[string]running{}}

// pump starts queued jobs, one per user. The caller holds the lock.
func pump() {
	for len(worker.running) < maxConcurrency {
		index := slices.IndexFunc(worker.queue, func(j job) bool { return !worker.activeUsers[j.userID] })
		if index == -1 {
			return
		}
		next := worker.queue[index]
		worker.queue = slices.Delete(worker.queue, index, index+1)
		start(next)
	}
}

// start runs a job in the background. The caller holds the lock.
func start(j job) {
	abort, cancel := context.WithCancel(context.Background())
	worker.running[j.key()] = running{j.userID, cancel}
	worker.activeUsers[j.userID] = true
	report.Go(when(j.correction, "claude-correction", "claude-task"), func() { runJob(abort, cancel, j) })
}

func runJob(abort context.Context, cancel context.CancelFunc, j job) {
	ctx := context.Background()
	var result processResult
	defer func() {
		if v := recover(); v != nil {
			reportJob(ctx, j, fmt.Errorf("panic: %v", v))
		}
		cancel()
		worker.Lock()
		defer worker.Unlock()
		delete(worker.running, j.key())
		delete(worker.activeUsers, j.userID)
		delete(worker.queued, j.key())
		if result == requeued {
			pushLocked(j)
		} else {
			pump()
		}
	}()
	process := processTask
	if j.correction {
		process = processCorrection
	}
	var err error
	if result, err = process(ctx, abort, j.taskID, instanceID()); err != nil {
		reportJob(ctx, j, err)
	}
}

func reportJob(ctx context.Context, j job, err error) {
	report.Error(ctx, err, report.Job(when(j.correction, "claude-correction", "claude-task")), report.Extra("taskId", j.taskID))
}

func pushLocked(j job) {
	if worker.queued[j.key()] {
		return
	}
	worker.queued[j.key()] = true
	worker.queue = append(worker.queue, j)
	pump()
}

func push(j job) {
	worker.Lock()
	defer worker.Unlock()
	pushLocked(j)
}

func wakeRun(taskID, userID string) { push(job{taskID: taskID, userID: userID}) }

func wakeCorrection(taskID, userID string) {
	push(job{taskID: taskID, userID: userID, correction: true})
}

func configured() bool { return claude.Configured() || claude.OpenRouterConfigured() }

// Enqueue is enqueueClaudeTaskIfEligible; errors are only reported.
func Enqueue(ctx context.Context, userID, taskID string) {
	err := func() error {
		if !configured() {
			return nil
		}
		processor, err := db.One[*string](ctx, app.DB(), db.F("select ai_task_processor from user_preferences where user_id = ?", userID))
		if err != nil || processor == nil || *processor == nil || **processor != "claude" {
			return err
		}
		if err := ensureRun(ctx, userID, taskID); err != nil {
			return err
		}
		wakeRun(taskID, userID)
		return nil
	}()
	if err != nil {
		report.Error(ctx, err, report.Job("claude-enqueue"), report.Extra("taskId", taskID))
	}
}

var (
	resolvedRunStates = []string{"succeeded", "dismissed", "superseded"}
	openRunStates     = []string{"queued", "retry_wait", "blocked", "proposed"}
)

// RequeueForEditedTask is requeueRunForEditedTask.
func RequeueForEditedTask(ctx context.Context, taskID string, contentEdited bool) error {
	resolved := db.In(db.Raw("claude_task_runs.state"), resolvedRunStates)
	cleared := func(column string) db.Frag {
		return db.F("CASE WHEN ? THEN NULL ELSE claude_task_runs."+column+" END", resolved)
	}
	set := js.NewObject(
		"state", "queued",
		"proposal", nil,
		"nextAttemptAt", nil,
		"failures", db.F("CASE WHEN ? THEN 0 ELSE claude_task_runs.failures END", resolved),
		"failureCode", cleared("failure_code"),
		"failureDetail", cleared("failure_detail"),
		"updatedAt", db.Raw("now()"),
	)
	reopened := db.F("(? and exists (select 1 from user_preferences where user_preferences.user_id = claude_task_runs.user_id and user_preferences.ai_task_processor = 'claude'))", resolved)
	if contentEdited {
		reopened = db.F("? or ?", reopened, db.In(db.Raw("claude_task_runs.state"), openRunStates))
	}
	userID, err := db.One[string](ctx, app.DB(), db.F(`update claude_task_runs set ? where claude_task_runs.task_id = ?
		and exists (select 1 from ai_tasks where ai_tasks.id = claude_task_runs.task_id and ai_tasks.status = 'pending')
		and (?) returning user_id`, db.UpdateSet(db.ClaudeTaskRuns, set), taskID, reopened))
	if err == nil && userID != nil {
		wakeRun(taskID, *userID)
	}
	return err
}

func runOwners(userID string) []string {
	worker.Lock()
	defer worker.Unlock()
	var owners []string
	for _, r := range worker.running {
		if (userID == "" || r.userID == userID) && !slices.Contains(owners, r.userID) {
			owners = append(owners, r.userID)
		}
	}
	return owners
}

func abortRuns(userID string) {
	worker.Lock()
	defer worker.Unlock()
	for _, r := range worker.running {
		if r.userID == userID {
			r.cancel()
		}
	}
}

// abortRunsWhereGated aborts the running jobs of users who may no longer call
// the model; "" asks about every user.
func abortRunsWhereGated(ctx context.Context, userID string) error {
	for _, owner := range runOwners(userID) {
		err := claude.AssertAllowed(ctx, owner)
		var gate *claude.GateError
		switch {
		case errors.As(err, &gate):
			abortRuns(owner)
		case err != nil && !errors.Is(err, claude.ErrProcessorChanged):
			return err
		}
	}
	return nil
}

type candidate struct {
	ID            string  `db:"id"`
	UserID        string  `db:"user_id"`
	State         *string `db:"state"`
	FailureCode   *string `db:"failure_code"`
	FailureDetail *string `db:"failure_detail"`
}

// blockedNeed is what a budget refusal said the run needs.
func (c candidate) blockedNeed() (float64, bool) {
	if c.State == nil || *c.State != "blocked" || c.FailureCode == nil || c.FailureDetail == nil || *c.FailureDetail == "" {
		return 0, false
	}
	if *c.FailureCode != claude.UserBudgetExhausted && *c.FailureCode != claude.GlobalBudgetExhausted {
		return 0, false
	}
	need, err := strconv.ParseFloat(js.Trim(*c.FailureDetail), 64)
	return need, err == nil && !math.IsNaN(need) && !math.IsInf(need, 0)
}

// Sweep is sweepClaudeTasks: it queues what waits for the worker.
func Sweep(ctx context.Context) error {
	if _, err := claude.AbandonStaleReservations(ctx); err != nil {
		return err
	}
	candidates, err := db.All[candidate](ctx, app.DB(), db.F(`SELECT t.id, t.user_id, r.state, r.failure_code, r.failure_detail FROM ai_tasks t
		JOIN user_preferences p ON p.user_id = t.user_id AND p.ai_task_processor = 'claude'
		LEFT JOIN claude_task_runs r ON r.task_id = t.id
		WHERE t.status = 'pending'
			AND ((r.task_id IS NULL AND t.created_at > now() - interval '7 days')
				OR r.state IN ('queued', 'blocked')
				OR (r.state = 'superseded' AND t.created_at > now() - interval '7 days')
				OR (r.state = 'retry_wait' AND r.next_attempt_at <= now())
				OR (r.state = 'running' AND r.lease_expires_at < now()))
		ORDER BY t.created_at
		LIMIT ?`, sweepLimit))
	if err != nil {
		return err
	}
	headrooms := map[string]claude.Headroom{}
	for _, c := range candidates {
		headroom, ok := headrooms[c.UserID]
		if !ok {
			if headroom, err = claude.HeadroomOf(ctx, c.UserID); err != nil {
				return err
			}
			headrooms[c.UserID] = headroom
		}
		if !headroom.Available {
			continue
		}
		if need, ok := c.blockedNeed(); ok && headroom.RemainingUSD+1e-9 < need {
			continue
		}
		if err := ensureRun(ctx, c.UserID, c.ID); err != nil {
			return err
		}
		wakeRun(c.ID, c.UserID)
	}

	// Corrections need no headroom check: a reply was only accepted while the
	// model was available, and a run that finds a gate closed says so in the
	// thread.
	corrections, err := db.All[struct {
		ID     string `db:"id"`
		UserID string `db:"user_id"`
	}](ctx, app.DB(), db.F(`SELECT c.task_id AS id, c.user_id FROM claude_task_corrections c
		WHERE c.state = 'queued'
			OR (c.state = 'retry_wait' AND c.next_attempt_at <= now())
			OR (c.state = 'running' AND c.lease_expires_at < now())
		ORDER BY c.updated_at
		LIMIT ?`, sweepLimit))
	if err != nil {
		return err
	}
	for _, c := range corrections {
		wakeCorrection(c.ID, c.UserID)
	}
	return nil
}

// StartWorker is startClaudeWorker; it returns at once and works until ctx is
// done.
func StartWorker(ctx context.Context) {
	worker.Lock()
	started := worker.started
	worker.started = true
	worker.Unlock()
	if started {
		return
	}
	if !configured() {
		report.Go("claude-corrections-unconfigured", func() {
			if err := failCorrectionsWithoutProcessor(ctx); err != nil {
				report.Error(ctx, err, report.Job("claude-corrections-unconfigured"))
			}
		})
		return
	}
	claude.OnAccessChanged(func(change claude.AccessChange) {
		report.Go("claude-access-changed", func() {
			if err := abortRunsWhereGated(ctx, change.UserID); err != nil {
				report.Error(ctx, err)
			}
		})
	})
	sweep := func() {
		if err := Sweep(ctx); err != nil {
			report.Error(ctx, err, report.Job("claude-sweep"))
		}
	}
	report.Go("claude-sweep", func() {
		ticker := time.NewTicker(sweepInterval)
		defer ticker.Stop()
		sweep()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				report.Go("claude-sweep", sweep)
			}
		}
	})
}
