package chat

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

var instanceID = sync.OnceValue(auth.NewUUID)

type job struct{ runID, userID string }

type activeRunState struct {
	userID string
	cancel context.CancelFunc
	stop   stopReason
	done   chan struct{}
	// again is set when the run was woken while the job was still winding down
	// (e.g. an approval that arrived as the run paused): start it once more.
	again bool
}

var worker = struct {
	sync.Mutex
	queue   []job
	queued  map[string]bool
	active  map[string]*activeRunState
	started bool
}{queued: map[string]bool{}, active: map[string]*activeRunState{}}

func runningFor(userID string) int {
	n := 0
	for _, entry := range worker.active {
		if entry.userID == userID {
			n++
		}
	}
	return n
}

// pump starts queued jobs. The caller holds the lock.
func pump() {
	for len(worker.active) < config.MaxConcurrentChatRuns {
		index := slices.IndexFunc(worker.queue, func(j job) bool { return runningFor(j.userID) < config.MaxConcurrentChatRunsPerUser })
		if index == -1 {
			return
		}
		next := worker.queue[index]
		worker.queue = slices.Delete(worker.queue, index, index+1)
		delete(worker.queued, next.runID)
		start(next)
	}
}

// start runs a job in the background. The caller holds the lock.
func start(j job) {
	abort, cancel := context.WithCancel(context.Background())
	entry := &activeRunState{userID: j.userID, cancel: cancel, done: make(chan struct{})}
	worker.active[j.runID] = entry
	report.Go("chat-run", func() {
		defer func() {
			cancel()
			worker.Lock()
			defer worker.Unlock()
			delete(worker.active, j.runID)
			if entry.again && entry.stop == "" {
				enqueueLocked(j.runID, j.userID)
			} else {
				pump()
			}
			close(entry.done)
		}()
		err := executeRun(abort, j.runID, instanceID(), func() stopReason {
			worker.Lock()
			defer worker.Unlock()
			return entry.stop
		})
		if err != nil {
			report.Error(context.Background(), err, report.Job("chat-run"), report.Extra("runId", j.runID))
		}
	})
}

func enqueueLocked(runID, userID string) {
	if running := worker.active[runID]; running != nil {
		running.again = true
		return
	}
	if worker.queued[runID] {
		return
	}
	worker.queued[runID] = true
	worker.queue = append(worker.queue, job{runID, userID})
	pump()
}

// enqueueRun queues a run that is in status "queued"; claiming it is atomic, so
// a duplicate wake-up is harmless.
func enqueueRun(runID, userID string) {
	worker.Lock()
	defer worker.Unlock()
	enqueueLocked(runID, userID)
}

// continueQueue starts the oldest waiting message of a conversation unless a
// run is active. A failure is reported and leaves the message waiting: the
// sweep tries again.
func continueQueue(ctx context.Context, conversationID string) {
	runID, userID, err := startNextQueued(ctx, conversationID)
	if err != nil {
		report.Error(ctx, err, report.Job("chat-queue"), report.Extra("conversationId", conversationID))
		return
	}
	if runID != "" {
		enqueueRun(runID, userID)
	}
}

// stopWait bounds the wait for a stopped run: a tool call in flight is not
// interrupted; after this the caller finishes the run itself and the fenced
// writes keep the old job from adding to it.
const stopWait = 10 * time.Second

// stopRun stops a run this process is working on and waits until it has wound
// down.
func stopRun(runID string, reason stopReason) {
	worker.Lock()
	if index := slices.IndexFunc(worker.queue, func(j job) bool { return j.runID == runID }); index != -1 {
		worker.queue = slices.Delete(worker.queue, index, index+1)
		delete(worker.queued, runID)
	}
	entry := worker.active[runID]
	if entry == nil {
		worker.Unlock()
		return
	}
	if entry.stop == "" {
		entry.stop = reason
	}
	entry.cancel()
	worker.Unlock()
	select {
	case <-entry.done:
	case <-time.After(stopWait):
	}
}

func activeOwners(userID string) []string {
	worker.Lock()
	defer worker.Unlock()
	var owners []string
	for _, entry := range worker.active {
		if (userID == "" || entry.userID == userID) && !slices.Contains(owners, entry.userID) {
			owners = append(owners, entry.userID)
		}
	}
	return owners
}

// abortRunsWhereGated aborts the running jobs of users who may no longer call
// the model; "" asks about every user.
func abortRunsWhereGated(ctx context.Context, userID string) error {
	for _, owner := range activeOwners(userID) {
		err := claude.AssertGates(ctx, owner)
		if err == nil {
			continue
		}
		var gate *claude.GateError
		if !errors.As(err, &gate) {
			return err
		}
		worker.Lock()
		for _, entry := range worker.active {
			if entry.userID != owner {
				continue
			}
			if entry.stop == "" {
				entry.stop = "gate"
			}
			entry.cancel()
		}
		worker.Unlock()
	}
	return nil
}

func isRunningHere(runID string) bool {
	worker.Lock()
	defer worker.Unlock()
	return worker.active[runID] != nil
}

type runRef struct {
	ID     string `db:"id"`
	UserID string `db:"user_id"`
}

var (
	interruptedByRestart = finalizeOptions{ending: ending{"interrupted", "server_restart"}, requireStale: true}
	expiredConfirmation  = finalizeOptions{
		ending: ending{"cancelled", "action_expired"}, actionStatus: "expired", onlyIf: []string{"awaiting_confirmation"},
	}
)

// Sweep is sweepChatRuns: runs a restart left running, pending confirmations
// that expired, and queued runs nobody works on.
func Sweep(ctx context.Context) error {
	stale, err := db.All[string](ctx, app.DB(), db.F(
		"select id from chat_runs where status = ? and (heartbeat_at is null or heartbeat_at < ?)", "running", staleBefore()))
	if err != nil {
		return err
	}
	for _, id := range stale {
		if isRunningHere(id) {
			continue
		}
		if _, err := finalizeRun(ctx, id, interruptedByRestart); err != nil {
			return err
		}
	}

	expired, err := db.All[string](ctx, app.DB(), db.F(
		"select distinct run_id from chat_tool_calls where action_status = ? and expires_at < now()", "pending"))
	if err != nil {
		return err
	}
	for _, id := range expired {
		if _, err := finalizeRun(ctx, id, expiredConfirmation); err != nil {
			return err
		}
	}

	waiting, err := db.All[runRef](ctx, app.DB(), db.F("select id, user_id from chat_runs where status in (?)", "queued"))
	if err != nil {
		return err
	}
	for _, run := range waiting {
		enqueueRun(run.ID, run.UserID)
	}
	conversations, err := conversationsWithWaitingMessages(ctx)
	if err != nil {
		return err
	}
	for _, id := range conversations {
		continueQueue(ctx, id)
	}

	if err := pruneTextDeltas(ctx); err != nil {
		return err
	}
	_, err = db.Exec(ctx, app.DB(), db.F("delete from chat_message_log where created_at < ?",
		clock.Now().Add(-2*config.ChatDayWindow).Truncate(time.Millisecond)))
	return err
}

// reconcileConversation brings one conversation up to date before it is read:
// stale runs, expired confirmations.
func reconcileConversation(ctx context.Context, conversationID string) error {
	run, err := db.One[db.ChatRunsRow](ctx, app.DB(), db.F("select ? from chat_runs where conversation_id = ? and status in (?, ?)",
		columns(db.ChatRuns), conversationID, "running", "awaiting_confirmation"))
	if err != nil || run == nil {
		return err
	}
	if run.Status == "running" {
		if isRunningHere(run.ID) || (run.HeartbeatAt != nil && !run.HeartbeatAt.Before(staleBefore())) {
			return nil
		}
		_, err = finalizeRun(ctx, run.ID, interruptedByRestart)
		return err
	}
	expired, err := db.One[string](ctx, app.DB(), db.F(
		"select id from chat_tool_calls where run_id = ? and action_status = ? and expires_at < now()", run.ID, "pending"))
	if err != nil || expired == nil {
		return err
	}
	_, err = finalizeRun(ctx, run.ID, expiredConfirmation)
	return err
}

// StartWorker is startChatWorker; it returns at once and sweeps until ctx is
// done.
func StartWorker(ctx context.Context) {
	worker.Lock()
	started := worker.started
	worker.started = true
	worker.Unlock()
	if started {
		return
	}
	claude.OnAccessChanged(func(change claude.AccessChange) {
		report.Go("chat-access-changed", func() {
			if err := abortRunsWhereGated(ctx, change.UserID); err != nil {
				report.Error(ctx, err)
			}
		})
	})
	followQueues()
	sweep := func() {
		if err := Sweep(context.WithoutCancel(ctx)); err != nil {
			report.Error(ctx, err, report.Job("chat-sweep"))
		}
	}
	report.Go("chat-sweep", func() {
		ticker := time.NewTicker(config.ChatSweepInterval)
		defer ticker.Stop()
		sweep()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				report.Go("chat-sweep", sweep)
			}
		}
	})
}

// followQueues lets every run that ends start the next queued message of its
// conversation.
func followQueues() {
	listener := func(ctx context.Context, run *db.ChatRunsRow) { continueQueue(ctx, run.ConversationID) }
	onRunFinished.Store(&listener)
}
