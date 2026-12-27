package claude

import (
	"context"
	"errors"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// FirstCallInputTokens is FIRST_CALL_INPUT_TOKENS of an AI task.
const FirstCallInputTokens = 33_000

// GateMinimum is the minimum cost of one call, priced with the model of its
// feature (the task model unless Feature says chat).
type GateMinimum struct {
	Feature string
	Cost    func(model string) float64
}

// MinTaskCall is minTaskCallUsd.
var MinTaskCall = GateMinimum{Cost: func(model string) float64 {
	return MaxCallCostUSD(model, FirstCallInputTokens, config.TaskMaxTokens,
		ServerToolAllowanceOf(TaskServerTools(model, true)))
}}

// Capability is ClaudeCapability.
type Capability struct {
	Available          bool            `json:"available"`
	RemainingBudgetUSD js.Opt[float64] `json:"remainingBudgetUsd"`
}

type gates struct {
	Enabled            bool     `db:"enabled"`
	MonthlyBudgetUSD   *float64 `db:"monthly_budget_usd"`
	Model              *string  `db:"model"`
	FallbackModels     []string `db:"fallback_models"`
	TaskModel          *string  `db:"task_model"`
	TaskFallbackModels []string `db:"task_fallback_models"`
}

func checkAccessGates(ctx context.Context, userID string) (*gates, error) {
	if !Configured() && !OpenRouterConfigured() {
		return nil, &GateError{Code: NotConfigured}
	}
	if enabled, err := Enabled(ctx, app.DB()); err != nil {
		return nil, err
	} else if !enabled {
		return nil, &GateError{Code: Disabled}
	}
	row, err := db.One[gates](ctx, app.DB(), db.F(
		"select enabled, monthly_budget_usd, model, fallback_models, task_model, task_fallback_models from claude_access where user_id = ?",
		userID))
	if err != nil {
		return nil, err
	}
	if row == nil || !row.Enabled {
		return nil, &GateError{Code: NoAccess}
	}
	return row, nil
}

type featureModels struct {
	model     string
	usable    bool
	providers []string
}

// The first model of a feature that can run, and every provider its list may
// send data to.
func modelsOf(ctx context.Context, access *ModelChoice, feature string) (featureModels, error) {
	list, err := LoadModelList(ctx, app.DB(), access, feature)
	if err != nil {
		return featureModels{}, err
	}
	usable := UsableModels(list)
	of := list
	if len(usable) > 0 {
		of = usable
	}
	providers := []string{}
	for _, id := range of {
		if p := ProviderOf(id); !slices.Contains(providers, p) {
			providers = append(providers, p)
		}
	}
	return featureModels{LeadingModel(list), len(usable) > 0, providers}, nil
}

// AssertGates is assertClaudeGates: the access gates without the processor
// preference, since a reply to a task Claude already handled does not depend on
// where new tasks are routed.
func AssertGates(ctx context.Context, userID string) error {
	_, err := checkAccessGates(ctx, userID)
	return err
}

// AssertAllowed is assertClaudeAllowed.
func AssertAllowed(ctx context.Context, userID string) error {
	if err := AssertGates(ctx, userID); err != nil {
		return err
	}
	return assertProcessor(ctx, app.DB(), userID)
}

// Headroom is ClaudeHeadroom.
type Headroom struct {
	Available    bool
	RemainingUSD float64
}

// GateState is headroom plus which gate is closed, when one is. Model is the
// first usable model of the feature and Providers those of its whole list, both
// present once the access gates passed.
type GateState struct {
	Headroom
	// BlockedBy is a gate code, or "" for null.
	BlockedBy string
	Model     string
	Providers []string
}

// HeadroomOf is getClaudeHeadroom.
func HeadroomOf(ctx context.Context, userID string) (Headroom, error) {
	state, err := GateStateOf(ctx, userID)
	return state.Headroom, err
}

// GateStateOf is getClaudeGateState.
func GateStateOf(ctx context.Context, userID string) (GateState, error) {
	return GateStateFor(ctx, userID, MinTaskCall)
}

// GateStateFor is gateStateFor: headroom against the minimum cost of one call of
// a feature, priced with the user's model for it.
func GateStateFor(ctx context.Context, userID string, minimum GateMinimum) (GateState, error) {
	states, err := GateStatesFor(ctx, userID, []GateMinimum{minimum})
	if err != nil {
		return GateState{}, err
	}
	return states[0], nil
}

// GateStatesFor is gateStatesFor: several minimums from one read of the gates
// and the month's spend.
func GateStatesFor(ctx context.Context, userID string, minimums []GateMinimum) ([]GateState, error) {
	states := make([]GateState, len(minimums))
	access, err := checkAccessGates(ctx, userID)
	if err != nil {
		var gate *GateError
		if errors.As(err, &gate) {
			for i := range states {
				states[i] = GateState{BlockedBy: gate.Code}
			}
			return states, nil
		}
		return nil, err
	}
	user, err := MonthSpend(ctx, app.DB(), userID)
	if err != nil {
		return nil, err
	}
	global, err := MonthSpend(ctx, app.DB(), "")
	if err != nil {
		return nil, err
	}
	userRemaining := EffectiveUserBudgetUSD(access.MonthlyBudgetUSD) - user.SpendUSD
	globalRemaining := app.Config().Claude.GlobalMonthlyBudgetUSD - global.SpendUSD
	remaining := min(userRemaining, globalRemaining)
	choice := &ModelChoice{access.Model, access.FallbackModels, access.TaskModel, access.TaskFallbackModels}
	task, err := modelsOf(ctx, choice, TaskModels)
	if err != nil {
		return nil, err
	}
	chat, err := modelsOf(ctx, choice, ChatModels)
	if err != nil {
		return nil, err
	}
	for i, minimum := range minimums {
		models := task
		if minimum.Feature == ChatModels {
			models = chat
		}
		state := GateState{Model: models.model, Providers: models.providers}
		if !models.usable {
			state.BlockedBy = NotConfigured
		} else {
			state.RemainingUSD = remaining
			state.Available = remaining >= minimum.Cost(models.model)
			if !state.Available {
				state.BlockedBy = GlobalBudgetExhausted
				if userRemaining <= globalRemaining {
					state.BlockedBy = UserBudgetExhausted
				}
			}
		}
		states[i] = state
	}
	return states, nil
}

// CapabilityOf is getClaudeCapability.
func CapabilityOf(ctx context.Context, userID string) (Capability, error) {
	headroom, err := HeadroomOf(ctx, userID)
	if err != nil || !headroom.Available {
		return Capability{}, err
	}
	remaining := js.Round(max(0, headroom.RemainingUSD)*100) / 100
	return Capability{Available: true, RemainingBudgetUSD: js.Opt[float64]{Set: true, V: remaining}}, nil
}

// CapabilitySafe is getClaudeCapabilitySafe.
func CapabilitySafe(ctx context.Context, userID string) Capability {
	capability, err := CapabilityOf(ctx, userID)
	if err != nil {
		report.Error(ctx, err, report.Job("claude-capability"))
		return Capability{}
	}
	return capability
}
