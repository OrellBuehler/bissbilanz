package enrichment

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	maxConcurrency         = 2
	requestSpacingMs       = 1000
	maxAttempts            = 4
	baseBackoffMs          = 5000
	maxBackoffMs           = 120_000
	maxConsecutiveFailures = 5
	batchSize              = 25
	sweepInterval          = 2 * time.Minute
)

var instanceID = auth.NewUUID()

// worker is the module state of worker.ts.
var worker = struct {
	sync.Mutex
	queue []string
	// running is the abort signal of each user's run.
	running       map[string]context.CancelFunc
	nextRequestAt int64
}{running: map[string]context.CancelFunc{}}

// backoffMillis is backoffMs.
func backoffMillis(attempt int, retryAfterSeconds *int) int64 {
	ms := int64(baseBackoffMs)
	if retryAfterSeconds != nil {
		ms = max(int64(*retryAfterSeconds)*1000, baseBackoffMs)
	} else {
		for range attempt - 1 {
			ms *= 3
		}
	}
	return min(ms, maxBackoffMs)
}

// waitForSlot keeps requests to the food databases a second apart; false when
// the run was aborted first.
func waitForSlot(signal context.Context) bool {
	if signal.Err() != nil {
		return false
	}
	worker.Lock()
	now := clock.Millis()
	previous := worker.nextRequestAt
	at := max(now, previous)
	worker.nextRequestAt = at + requestSpacingMs
	worker.Unlock()
	if at <= now {
		return true
	}
	timer := time.NewTimer(time.Duration(at-now) * time.Millisecond)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-signal.Done():
		worker.Lock()
		defer worker.Unlock()
		if worker.nextRequestAt == at+requestSpacingMs {
			worker.nextRequestAt = previous
		}
		return false
	}
}

// lookupWithRetry gives false when the run has to stop.
func lookupWithRetry(ctx, signal context.Context, userID, barcode string) (openfoodfacts.Lookup, bool, error) {
	var none openfoodfacts.Lookup
	for attempt := 1; ; attempt++ {
		if !waitForSlot(signal) {
			return none, false, nil
		}
		held, err := renewLease(ctx, userID, instanceID)
		if err != nil || !held {
			return none, false, err
		}
		lookup := lookupBarcode(ctx, barcode)
		if lookup.Status != "unavailable" {
			return lookup, true, nil
		}
		report.Breadcrumb(ctx, "food-enrichment", "Open Food Facts unavailable", true,
			map[string]any{"attempt": attempt, "httpStatus": lookup.HTTPStatus, "retryAfterSeconds": lookup.RetryAfterSeconds})
		worker.Lock()
		worker.nextRequestAt = max(worker.nextRequestAt, clock.Millis()+backoffMillis(attempt, lookup.RetryAfterSeconds))
		worker.Unlock()
		if attempt >= maxAttempts {
			return lookup, true, nil
		}
	}
}

// processed is what a food counts as, with the cause of a failure.
type processed struct {
	outcome string
	cause   map[string]any
}

func failure(reason string, more map[string]any) *processed {
	cause := map[string]any{"reason": reason}
	for key, value := range more {
		cause[key] = value
	}
	return &processed{"failed", cause}
}

// caught turns a panic into the error the step's catch would get.
func caught(err *error) {
	if p := recover(); p != nil {
		*err = fmt.Errorf("panic: %v", p)
	}
}

// swissStep gives nil when the run has to stop.
func swissStep(ctx, signal context.Context, userID string, food due, run *runState) (*processed, error) {
	if !waitForSlot(signal) {
		return nil, nil
	}
	held, err := renewLease(ctx, userID, instanceID)
	if err != nil || !held {
		return nil, err
	}
	status, err := func() (status string, err error) {
		defer caught(&err)
		return enrichFromSwiss(ctx, userID, food.ID, run.lang)
	}()
	if err != nil {
		report.Error(ctx, err, report.Job("food-enrichment"), report.Tag("source", "swiss-foods"),
			report.Extra("foodId", food.ID))
		return failure("error", map[string]any{"error": db.ClientText(err)}), nil
	}
	switch status {
	case "unavailable":
		run.swissPaused = true
		report.Breadcrumb(ctx, "food-enrichment",
			"Swiss Food Composition Database unavailable: the run goes on without it", true,
			map[string]any{"foodId": food.ID})
		return &processed{outcome: "skipped"}, nil
	case "gone":
		status = "skipped"
	}
	return &processed{outcome: status}, nil
}

func offStep(ctx, signal context.Context, userID string, food due) (*processed, error) {
	barcode := ""
	if food.Barcode != nil {
		barcode = *food.Barcode
	}
	lookup, going, err := lookupWithRetry(ctx, signal, userID, barcode)
	if err != nil || !going {
		return nil, err
	}
	switch lookup.Status {
	case "unavailable":
		var cause any
		if lookup.Err != nil {
			cause = lookup.Err.Error()
		}
		return failure("off_unavailable", map[string]any{"httpStatus": lookup.HTTPStatus, "error": cause}), nil
	case "invalid":
		return failure("off_invalid_response", map[string]any{"issues": lookup.Issues}), nil
	}
	outcome, err := func() (outcome Outcome, err error) {
		defer caught(&err)
		return applyLookup(ctx, userID, food.ID, barcode, lookup)
	}()
	if err != nil {
		report.Error(ctx, err, report.Job("food-enrichment"), report.Extra("foodId", food.ID))
		return failure("error", map[string]any{"error": db.ClientText(err)}), nil
	}
	if outcome.Status == "gone" {
		outcome.Status = "skipped"
	}
	return &processed{outcome: outcome.Status}, nil
}

type runState struct {
	lang        string
	swissPaused bool
}

// processFood looks a generic food up in the Swiss database and a barcode food
// in Open Food Facts. Once the Swiss database cannot be reached, the rest of the
// run leaves its foods as skipped, so they stay candidates.
func processFood(ctx, signal context.Context, userID string, food due, run *runState) (*processed, error) {
	if food.Off {
		return offStep(ctx, signal, userID, food)
	}
	if !food.Swiss || run.swissPaused {
		return &processed{outcome: "skipped"}, nil
	}
	return swissStep(ctx, signal, userID, food, run)
}

func runJob(ctx, signal context.Context, userID string) error {
	job, err := claimJob(ctx, userID, instanceID)
	if err != nil || job == nil {
		return err
	}
	cursor := job.Cursor
	failures := 0
	lang, err := userSwissLang(ctx, userID)
	if err != nil {
		return err
	}
	run := &runState{lang: lang}
	for {
		batch, err := nextCandidates(ctx, userID, cursor, batchSize)
		if err != nil {
			return err
		}
		if len(batch) == 0 {
			return finishJob(ctx, userID, instanceID, "completed")
		}
		for _, food := range batch {
			done, err := processFood(ctx, signal, userID, food, run)
			if err != nil {
				return err
			}
			if done == nil {
				return releaseLease(ctx, userID, instanceID)
			}
			state, err := recordProgress(ctx, userID, instanceID, food.ID, done.outcome)
			if err != nil {
				return err
			}
			if state != "running" {
				if state != "" {
					return releaseLease(ctx, userID, instanceID)
				}
				return nil
			}
			cursor = &food.ID
			if done.outcome == "failed" {
				failures++
			} else {
				failures = 0
			}
			if failures >= maxConsecutiveFailures {
				options := []report.Option{report.Warning, report.Job("food-enrichment"),
					report.Extra("consecutiveFailures", failures), report.Extra("foodId", food.ID)}
				for key, value := range done.cause {
					options = append(options, report.Extra(key, value))
				}
				report.Message(ctx, "Food enrichment run failed", options...)
				return finishJob(ctx, userID, instanceID, "failed")
			}
		}
	}
}

func runQueued(ctx, signal context.Context, userID string) {
	defer func() {
		worker.Lock()
		worker.running[userID]()
		delete(worker.running, userID)
		worker.Unlock()
		pump(ctx)
	}()
	err := func() (err error) {
		defer func() {
			if p := recover(); p != nil {
				err = errors.New(fmt.Sprint(p))
			}
		}()
		return runJob(ctx, signal, userID)
	}()
	if err != nil {
		report.Error(ctx, err, report.Job("food-enrichment"))
		if err := finishJob(ctx, userID, instanceID, "failed"); err != nil {
			report.Error(ctx, err, report.Job("food-enrichment"))
		}
	}
}

func pump(ctx context.Context) {
	worker.Lock()
	defer worker.Unlock()
	for len(worker.running) < maxConcurrency {
		index := slices.IndexFunc(worker.queue, func(userID string) bool { return worker.running[userID] == nil })
		if index < 0 {
			return
		}
		userID := worker.queue[index]
		worker.queue = slices.Delete(worker.queue, index, index+1)
		signal, cancel := context.WithCancel(ctx)
		worker.running[userID] = cancel
		report.Go("food-enrichment", func() { runQueued(ctx, signal, userID) })
	}
}

// wake queues the user's job and runs it when there is room.
func wake(ctx context.Context, userID string) {
	ctx = context.WithoutCancel(ctx)
	worker.Lock()
	if !slices.Contains(worker.queue, userID) {
		worker.queue = append(worker.queue, userID)
	}
	worker.Unlock()
	pump(ctx)
}

func abort(userID string) {
	worker.Lock()
	defer worker.Unlock()
	if cancel := worker.running[userID]; cancel != nil {
		cancel()
	}
}

func sweep(ctx context.Context) {
	users, err := resumableJobs(ctx)
	if err != nil {
		log.Printf("[food-enrichment-sweep] Error: %v", err)
		report.Error(ctx, err, report.Job("food-enrichment-sweep"))
		return
	}
	for _, userID := range users {
		wake(ctx, userID)
	}
}

// StartWorker is startFoodEnrichmentWorker: jobs left behind are taken up now
// and every two minutes until ctx ends.
func StartWorker(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(sweepInterval)
		defer ticker.Stop()
		for {
			sweep(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}
