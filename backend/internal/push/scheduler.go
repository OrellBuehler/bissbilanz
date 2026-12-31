package push

import (
	"context"
	"log"
	"os"
	"sync/atomic"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

var running atomic.Bool

func tick(ctx context.Context) {
	// A tick that overruns its minute must not stack up behind the next one.
	if !running.CompareAndSwap(false, true) {
		return
	}
	report.Go("push-reminders", func() {
		defer running.Store(false)
		if err := dispatch(ctx, clock.Now()); err != nil {
			log.Printf("[push-reminders] Tick failed: %v", err)
			report.Error(ctx, err, report.Job("push-reminders"))
		}
	})
}

// StartScheduler is startReminderScheduler: a tick now, at the next full minute
// and every minute from there, until ctx ends. Nothing starts without Web Push
// or under test.
func StartScheduler(ctx context.Context) {
	if os.Getenv("VITEST") != "" || app.Config().NodeEnv == "test" {
		return
	}
	if _, ok := Config(); !ok {
		return
	}
	tick(ctx)
	wait := time.Duration(60000-clock.Millis()%60000) * time.Millisecond
	report.Go("push-reminders-timer", func() {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		minutes := time.NewTicker(time.Minute)
		defer minutes.Stop()
		tick(ctx)
		for {
			select {
			case <-ctx.Done():
				return
			case <-minutes.C:
				tick(ctx)
			}
		}
	})
	log.Print("[push-reminders] Scheduler started")
}
