package tasks

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	maxLogCallsPerRun     = 30
	maxFoodsCreatedPerRun = 5

	nudge           = "Your reply was cut off. Keep it short: call complete_ai_task or dismiss_ai_task now."
	nudgeNoTerminal = "You have not finished. Call complete_ai_task or dismiss_ai_task now."
)

type loaded struct {
	task    *db.AITasksRow
	mode    string
	setup   *userSetup
	content []any
	options claude.AssistantOptions
}

func loadInputs(ctx context.Context, r *run, locale *string) (*loaded, error) {
	task, err := aitasks.Get(ctx, r.UserID, r.TaskID)
	if err != nil || task == nil || task.Status != "pending" {
		return nil, err
	}
	prefs, err := db.One[struct {
		AutoLog bool `db:"auto_log"`
		claude.AssistantOptionsRow
	}](ctx, app.DB(), db.F("select ai_task_auto_log as auto_log, "+claude.AssistantOptionColumns+
		" from user_preferences where user_id = ?", r.UserID))
	if err != nil {
		return nil, err
	}
	in := &loaded{task: task, mode: modeReview, options: claude.ResolveAssistantOptions(nil)}
	if prefs != nil {
		in.options = claude.ResolveAssistantOptions(&prefs.AssistantOptionsRow)
	}
	switch {
	case r.Mode != nil && (*r.Mode == modeAutoLog || *r.Mode == modeReview):
		in.mode = *r.Mode
	case prefs != nil && prefs.AutoLog:
		in.mode = modeAutoLog
	}
	ledger, err := listLoggedLedger(ctx, app.DB(), r.TaskID, r.UserID)
	if err != nil {
		return nil, err
	}
	if in.setup, err = loadUserSetup(ctx, r.UserID, task); err != nil {
		return nil, err
	}
	logged := make([]string, len(ledger))
	for i, row := range ledger {
		logged[i] = row.Summary
	}
	in.content, err = buildTaskUserContent(
		promptTask{description: task.Description, date: task.Date, mealType: task.MealType, eatenAt: task.EatenAt},
		promptContext{mode: in.mode, locale: locale, timeZone: in.setup.timeZone, mealTypes: in.setup.mealTypes,
			photos: in.setup.photos, alreadyLogged: logged})
	if err != nil {
		return nil, err
	}
	return in, in.setup.loadModels(ctx, r.UserID)
}

func hasStatus(ctx context.Context, userID, taskID, status string) (bool, error) {
	task, err := aitasks.Get(ctx, userID, taskID)
	if err != nil || task == nil {
		return false, err
	}
	return task.Status == status, nil
}

func runTask(ctx context.Context, r *run, in *loaded, o *outcome, signal context.Context) error {
	task := in.task
	tools := newToolContext()
	tools.userID = r.UserID
	tools.task = toolTask{task.ID, task.Date, task.MealType, task.EatenAt}
	tools.mode, tools.timeZone, tools.locale, tools.fence = in.mode, in.setup.timeZone, o.locale, o.fence
	tools.realServings, tools.createFoods = in.options.RealServings, in.options.CreateFoods
	tools.signal = signal
	logCalls := 0

	imageCount := countImages(in.content)
	route, err := claude.NewModelRoute(in.setup.models, config.AITaskFeature, imageCount > 0)
	if err != nil {
		return err
	}
	loop := &toolLoop{
		userID:  r.UserID,
		taskID:  task.ID,
		feature: config.AITaskFeature,
		route:   route,
		prepare: func(model string) ([]any, []any) {
			declared := runTools(model, in.options, taskTools)
			return taskSystem(in.options, declared), declared
		},
		content:         in.content,
		imageCount:      imageCount,
		signal:          signal,
		nudge:           nudge,
		nudgeNoTerminal: nudgeNoTerminal,
		isTerminal:      isTerminalTool,
		regate: func() (bool, error) {
			if err := claude.AssertAllowed(ctx, r.UserID); err != nil {
				return false, err
			}
			pending, err := hasStatus(ctx, r.UserID, task.ID, "pending")
			if err != nil || pending {
				return pending, err
			}
			return false, o.supersede(ctx)
		},
		reject: func(block toolUse) string {
			switch {
			case block.name == "log_food" && logCalls >= maxLogCallsPerRun:
				return "Too many log_food calls for this meal. Finish with complete_ai_task or dismiss_ai_task."
			case block.name == "create_food" && len(tools.createdFoods) >= maxFoodsCreatedPerRun:
				return "Too many new foods for one meal. Log the rest as quick entries."
			}
			return ""
		},
		runTool: func(block toolUse) (toolResult, error) {
			if block.name == "log_food" {
				logCalls++
			}
			return runTaskTool(ctx, block.name, block.input, tools)
		},
		onRefusal:    func() error { return o.dismiss(ctx, "claude_refused", nil) },
		onIncomplete: func() error { return o.dismiss(ctx, "claude_incomplete", nil) },
	}
	return loop.run(ctx)
}

// processResult says whether the job goes to the back of the queue again.
type processResult bool

const requeued processResult = true

func handleFailure(ctx context.Context, failed error, r *run, o *outcome, mode string) (processResult, error) {
	if errors.Is(failed, claude.ErrProcessorChanged) {
		return false, o.supersedeOrStop(ctx, mode)
	}
	var gate *claude.GateError
	if errors.As(failed, &gate) {
		return false, o.stopOrBlock(ctx, mode, gate)
	}
	if errors.Is(failed, claude.ErrAborted) {
		err := claude.AssertAllowed(ctx, r.UserID)
		switch {
		case errors.As(err, &gate):
			return false, o.stopOrBlock(ctx, mode, &claude.GateError{Code: gate.Code})
		case errors.Is(err, claude.ErrProcessorChanged):
			return false, o.supersedeOrStop(ctx, mode)
		case err != nil:
			return false, err
		}
		return requeued, o.requeue(ctx)
	}
	if api := apiError(failed); api != nil {
		if api.Topic == claude.TopicImagesUnsupported {
			return false, o.dismissUnreadablePhotos(ctx)
		}
		if api.Retryable {
			return false, o.retryOrDismiss(ctx, r.Failures, failureDetail(failed))
		}
		return false, o.dismiss(ctx, "claude_error", failureDetail(failed))
	}
	report.Error(ctx, failed, report.Job("claude-task"))
	return false, o.retryOrDismiss(ctx, r.Failures, failureDetail(failed))
}

// attempt is one claimed run or correction under its lease: run does the work
// with a signal that ends with the job or the lease, and fail records an error.
func attempt(ctx, job context.Context, fence Fence, run func(signal context.Context) error,
	fail func(err error) (processResult, error)) (processResult, error) {
	signal, cancel := context.WithCancel(job)
	defer cancel()
	stop, lost := startHeartbeat(ctx, fence, cancel)
	defer stop()

	err := run(signal)
	if err == nil || errors.Is(err, claude.ErrLeaseLost) || lost() {
		return false, nil
	}
	result, err := fail(err)
	if errors.Is(err, claude.ErrLeaseLost) {
		return false, nil
	}
	return result, err
}

// processTask is processTask: the first conversation of a queued task. job is
// done when the worker aborts the run.
func processTask(ctx, job context.Context, taskID, instance string) (processResult, error) {
	r, err := claimRun(ctx, taskID, instance)
	if err != nil {
		return false, err
	}
	if r == nil {
		return false, supersedeIfProcessorChanged(ctx, taskID)
	}
	fence := Fence{TaskID: taskID, Instance: instance, Attempt: r.Attempt}
	o := &outcome{fence: fence, userID: r.UserID, taskID: taskID}
	mode := modeReview
	if r.Mode != nil && *r.Mode == modeAutoLog {
		mode = modeAutoLog
	}
	return attempt(ctx, job, fence, func(signal context.Context) error {
		var err error
		if o.locale, err = loadLocale(ctx, r.UserID); err != nil {
			return err
		}
		if r.Failures >= maxFailures {
			return o.dismiss(ctx, "claude_error", "lease_expired")
		}
		in, err := loadInputs(ctx, r, o.locale)
		if err != nil {
			return err
		}
		if in == nil {
			return o.supersede(ctx)
		}
		mode = in.mode
		return runTask(ctx, r, in, o, signal)
	}, func(err error) (processResult, error) {
		return handleFailure(ctx, err, r, o, mode)
	})
}
