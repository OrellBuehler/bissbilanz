// Package tasks is $lib/server/claude/tasks: the server's own processor of the
// AI task queue. It runs a task's first conversation with the model, the
// corrections the user's replies ask for, and the worker behind both.
package tasks

import "github.com/OrellBuehler/bissbilanz/backend/internal/db"

// The modes of a run: whether the model's entries are written or only proposed.
const (
	modeAutoLog = "auto_log"
	modeReview  = "review"
)

// correctionKind marks the fence of a correction.
const correctionKind = "correction"

// Fence is the hold of one attempt on a task's run; every write of the attempt
// checks it.
type Fence struct {
	TaskID, Instance string
	Attempt          int
	Kind             string
}

type run = db.ClaudeTaskRunsRow

// How a task ended.
const (
	outcomeCompleted  = "completed"
	outcomeProposed   = "proposed"
	outcomeDismissed  = "dismissed"
	outcomeSuperseded = "superseded"
)
