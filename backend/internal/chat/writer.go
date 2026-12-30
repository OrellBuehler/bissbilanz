package chat

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

var errLeaseLost = errors.New("Chat run lease lost")

type fence struct{ conversationID, runID, instanceID string }

// fenced is a write of the run, done only while this process still owns it. The
// conversation row is locked first, as finalizeRun does, so a run that was
// finished elsewhere never gets another event, transcript turn or tool
// execution.
func fenced(ctx context.Context, f fence, write func(tx *db.Tx) error) error {
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.F("select id from chat_conversations where id = ? for update", f.conversationID)); err != nil {
			return err
		}
		run, err := db.One[string](ctx, tx, db.F("select id from chat_runs where id = ? and status = ? and lease_owner = ?",
			f.runID, "running", f.instanceID))
		if err != nil {
			return err
		}
		if run == nil {
			return errLeaseLost
		}
		return write(tx)
	})
	if err != nil {
		return err
	}
	notifyConversation(f.conversationID)
	return nil
}

type pendingText struct {
	part int
	text string
}

// eventWriter writes a run's events in order. Text deltas are batched (one
// event per ChatTextFlush) and every other event first flushes the pending
// text, so the stream a client replays is the one the parts were folded from.
// parts belongs to the run's goroutine; mu guards the pending text and keeps
// the writes of the flush timer in line.
type eventWriter struct {
	ctx       context.Context
	fence     fence
	messageID string
	parts     []any

	mu      sync.Mutex
	failure error
	pending *pendingText
	timer   *time.Timer
	// textPart is the part the text goes to, -1 for none.
	textPart int
}

func (w *eventWriter) text(delta string) {
	if delta == "" {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.textPart < 0 {
		w.textPart = len(w.parts)
		w.parts = setPart(w.parts, w.textPart, js.NewObject("type", "text", "text", ""))
	}
	if part := partAt(w.parts, w.textPart); part != nil && part.Get("type") == "text" {
		part.Set("text", concat(str(part.Get("text")), delta))
	}
	if w.pending != nil && w.pending.part == w.textPart {
		w.pending.text = concat(w.pending.text, delta)
	} else {
		w.flushLocked()
		w.pending = &pendingText{w.textPart, delta}
	}
	if w.timer == nil {
		w.timer = time.AfterFunc(config.ChatTextFlush, func() {
			defer recoverJob(w.ctx, "chat-run")
			w.mu.Lock()
			defer w.mu.Unlock()
			w.flushLocked()
		})
	}
}

func (w *eventWriter) endText() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.flushLocked()
	w.textPart = -1
}

func (w *eventWriter) nextPartIndex() int {
	w.endText()
	return len(w.parts)
}

func (w *eventWriter) emit(e event) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.flushLocked()
	w.parts = applyEvent(w.parts, e)
	w.writeLocked(e)
}

// apply takes an event the caller writes in its own transaction.
func (w *eventWriter) apply(e event) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.flushLocked()
	w.parts = applyEvent(w.parts, e)
}

func (w *eventWriter) stopTimerLocked() {
	if w.timer != nil {
		w.timer.Stop()
	}
	w.timer = nil
}

func (w *eventWriter) flushLocked() {
	w.stopTimerLocked()
	if w.pending == nil {
		return
	}
	pending := w.pending
	w.pending = nil
	w.writeLocked(js.NewObject("type", "text_delta", "runId", w.fence.runID, "messageId", w.messageID,
		"partIndex", float64(pending.part), "text", pending.text))
}

func (w *eventWriter) writeLocked(e event) {
	if w.failure != nil {
		return
	}
	w.failure = fenced(w.ctx, w.fence, func(tx *db.Tx) error {
		_, err := appendEvents(w.ctx, tx, w.fence.conversationID, []event{e})
		return err
	})
}

func (w *eventWriter) flush() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.flushLocked()
	return w.failure
}

func (w *eventWriter) close() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.stopTimerLocked()
}

// recoverJob reports the panic of a background goroutine instead of ending the
// process.
func recoverJob(ctx context.Context, job string) {
	if v := recover(); v != nil {
		report.Error(ctx, report.Panicked(v), report.Job(job), report.Fatal)
	}
}
