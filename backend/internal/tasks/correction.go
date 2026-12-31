package tasks

import (
	"context"
	"errors"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	correctionNudge           = "Your reply was cut off. Keep it short: call reply_to_user now."
	correctionNudgeNoTerminal = "You have not finished. Call reply_to_user now."
)

type loadedCorrection struct {
	tools   *correctionContext
	content []any
	setup   *userSetup
	options claude.AssistantOptions
}

func loadCorrectionInputs(ctx context.Context, row *correctionRow, fence Fence, locale *string,
	signal context.Context) (*loadedCorrection, error) {
	userID, taskID := row.UserID, row.TaskID
	task, err := aitasks.Get(ctx, userID, taskID)
	if err != nil || task == nil || task.Status != "completed" || task.ProcessedBy == nil || *task.ProcessedBy != "claude" {
		return nil, err
	}
	setup, err := loadUserSetup(ctx, userID, task)
	if err != nil {
		return nil, err
	}
	prefs, err := db.One[claude.AssistantOptionsRow](ctx, app.DB(), db.F(
		"select "+claude.AssistantOptionColumns+" from user_preferences where user_id = ?", userID))
	if err != nil {
		return nil, err
	}
	thread, err := db.All[db.ClaudeTaskMessagesRow](ctx, app.DB(), db.F(
		"select ? from claude_task_messages where task_id = ? and user_id = ? order by created_at asc, id asc",
		db.ClaudeTaskMessages.Columns(""), taskID, userID))
	if err != nil {
		return nil, err
	}
	index := slices.IndexFunc(thread, func(m db.ClaudeTaskMessagesRow) bool { return m.ID == row.MessageID })
	if index == -1 {
		return nil, nil
	}
	message := thread[index]

	options := claude.ResolveAssistantOptions(prefs)
	shared := newToolContext()
	shared.userID = userID
	shared.task = toolTask{task.ID, task.Date, task.MealType, task.EatenAt}
	shared.mode, shared.timeZone, shared.locale, shared.fence = modeReview, setup.timeZone, locale, fence
	shared.realServings, shared.createFoods = options.RealServings, options.CreateFoods
	shared.signal = signal
	scoped := scopedTask{id: task.ID, userID: userID, date: task.Date}
	if task.CreatedEntryIDs != nil {
		scoped.createdEntryIDs = *task.CreatedEntryIDs
	}
	tools := newCorrectionContext(scoped, shared, message.CreatedAt)
	if err := tools.load(ctx); err != nil {
		return nil, err
	}
	state, err := tools.render(ctx)
	if err != nil {
		return nil, err
	}
	history := make([]threadLine, index)
	for i, m := range thread[:index] {
		history[i] = threadLine{m.Role, m.Outcome, m.Text}
	}
	content, err := buildCorrectionUserContent(
		promptTask{description: task.Description, date: task.Date, mealType: task.MealType, eatenAt: task.EatenAt,
			resultSummary: task.ResultSummary},
		correctionPromptContext{locale: locale, timeZone: setup.timeZone, mealTypes: setup.mealTypes,
			photos: setup.photos, history: history, message: message.Text, state: state})
	if err != nil {
		return nil, err
	}
	if err := setup.loadModels(ctx, userID); err != nil {
		return nil, err
	}
	return &loadedCorrection{tools, content, setup, options}, nil
}

func runCorrection(ctx context.Context, row *correctionRow, in *loadedCorrection, c *correction, signal context.Context) error {
	tools := in.tools
	imageCount := countImages(in.content)
	route, err := claude.NewModelRoute(in.setup.models, config.AITaskReplyFeature, imageCount > 0)
	if err != nil {
		return err
	}
	loop := &toolLoop{
		userID:  row.UserID,
		taskID:  row.TaskID,
		feature: config.AITaskReplyFeature,
		route:   route,
		prepare: func(model string) ([]any, []any) {
			declared := runTools(model, in.options, correctionTools)
			return correctionSystem(in.options, declared), declared
		},
		content:         in.content,
		imageCount:      imageCount,
		signal:          signal,
		nudge:           correctionNudge,
		nudgeNoTerminal: correctionNudgeNoTerminal,
		isTerminal:      isCorrectionTerminal,
		regate: func() (bool, error) {
			if err := claude.AssertGates(ctx, row.UserID); err != nil {
				return false, err
			}
			completed, err := hasStatus(ctx, row.UserID, row.TaskID, "completed")
			if err != nil || completed {
				return completed, err
			}
			return false, errTaskChanged
		},
		reject: func(block toolUse) string {
			switch {
			case isEntryTool(block.name) && tools.entryChanges >= maxEntryChangesPerCorrection:
				return "Too many entry changes for one reply. Save what you have with reply_to_user."
			case block.name == "create_food" && tools.exceedsFoodCap(block.input, maxFoodsCreatedPerRun):
				return "Too many new foods for one reply."
			}
			return ""
		},
		runTool:      func(block toolUse) (toolResult, error) { return tools.runTool(ctx, block.name, block.input) },
		onRefusal:    func() error { return c.fail(ctx, "claude_refused", nil, "") },
		onIncomplete: func() error { return c.fail(ctx, "claude_incomplete", nil, "") },
	}
	return loop.run(ctx)
}

func handleCorrectionFailure(ctx context.Context, failed error, row *correctionRow, c *correction) (processResult, error) {
	if errors.Is(failed, errTaskChanged) {
		return false, c.fail(ctx, "task_changed", nil, "")
	}
	var gate *claude.GateError
	if errors.As(failed, &gate) {
		return false, c.fail(ctx, gate.Code, nil, "")
	}
	if errors.Is(failed, claude.ErrAborted) {
		if err := claude.AssertGates(ctx, row.UserID); err != nil {
			if !errors.As(err, &gate) {
				return false, err
			}
			return false, c.fail(ctx, gate.Code, nil, "")
		}
		return requeued, c.requeue(ctx)
	}
	if api := apiError(failed); api != nil {
		if api.Topic == claude.TopicImagesUnsupported {
			return false, c.fail(ctx, "claude_error", "images_unsupported",
				correctionPhotosUnsupportedText(c.locale))
		}
		if api.Retryable {
			return false, c.retryOrFail(ctx, row.Failures, failureDetail(failed))
		}
		return false, c.fail(ctx, "claude_error", failureDetail(failed), "")
	}
	report.Error(ctx, failed, report.Job("claude-correction"))
	return false, c.retryOrFail(ctx, row.Failures, failureDetail(failed))
}

// processCorrection answers the user's latest reply on a completed task. Every
// change is staged until the model's reply_to_user saves them with its answer,
// so a run that fails, is aborted or loses its lease leaves the diary as it was.
func processCorrection(ctx, job context.Context, taskID, instance string) (processResult, error) {
	row, err := claimCorrection(ctx, taskID, instance)
	if err != nil || row == nil {
		return false, err
	}
	fence := Fence{TaskID: taskID, Instance: instance, Attempt: row.Attempt, Kind: correctionKind}
	c := &correction{fence: fence, userID: row.UserID, taskID: taskID}
	return attempt(ctx, job, fence, func(signal context.Context) error {
		var err error
		if c.locale, err = loadLocale(ctx, row.UserID); err != nil {
			return err
		}
		if row.Failures >= maxFailures {
			return c.fail(ctx, "claude_error", "lease_expired", "")
		}
		in, err := loadCorrectionInputs(ctx, row, fence, c.locale, signal)
		if err != nil {
			return err
		}
		if in == nil {
			return c.fail(ctx, "task_changed", nil, "")
		}
		return runCorrection(ctx, row, in, c, signal)
	}, func(err error) (processResult, error) {
		return handleCorrectionFailure(ctx, err, row, c)
	})
}
