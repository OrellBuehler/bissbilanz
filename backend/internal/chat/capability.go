package chat

import (
	"context"
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

var minChatCall = claude.GateMinimum{Feature: config.ChatFeature, Cost: func(model string) float64 {
	return claude.MaxCallCostUSD(model, config.ChatFirstCallInputTokens, config.ChatMinOutputTokens,
		claude.ServerToolAllowanceOf(claude.TaskServerTools(model, true)))
}}

// outputLimit is chatOutputLimit: max_tokens of one chat call. It is the admin's
// setting, less where the limits of an OpenRouter model end earlier, and halved
// while its reservation would leave the budget without room for another call.
func outputLimit(ctx context.Context, userID, model string, params claude.CallParams, imageCount int) (int, error) {
	limit, err := claude.ChatMaxOutputTokens(ctx, app.DB())
	if err != nil {
		return 0, err
	}
	state, err := gateState(ctx, userID)
	if err != nil {
		return 0, err
	}
	input := claude.EstimateInputTokens(params, imageCount)
	tools := claude.ServerToolAllowanceOf(params.Tools)
	spendable := state.RemainingUSD - minChatCall.Cost(model)
	if entry, ok := claude.Catalog(model); ok {
		if entry.MaxOutputTokens != nil {
			limit = min(limit, float64(*entry.MaxOutputTokens))
		}
		limit = min(limit, float64(entry.ContextLength)-input)
	}
	for limit > config.ChatMinOutputTokens && claude.MaxCallCostUSD(model, input, limit, tools) > spendable {
		limit = math.Floor(limit / 2)
	}
	return int(max(limit, config.ChatMinOutputTokens)), nil
}

// Capability is ChatCapability.
type Capability struct {
	Available          bool             `json:"available"`
	BlockedReason      js.Opt[string]   `json:"blockedReason"`
	RemainingBudgetUSD js.Opt[float64]  `json:"remainingBudgetUsd"`
	Queue              js.Opt[bool]     `json:"queue"`
	Provider           js.Opt[string]   `json:"provider"`
	Providers          js.Opt[[]string] `json:"providers"`
}

func round2(v float64) float64 { return js.Round(v*100) / 100 }

func gateState(ctx context.Context, userID string) (claude.GateState, error) {
	return claude.GateStateFor(ctx, userID, minChatCall)
}

func toCapability(state claude.GateState) Capability {
	var c Capability
	// One provider is named as provider, several only as providers: a build that
	// knows just the first field then words its notice generically.
	switch {
	case len(state.Providers) == 1:
		c.Provider = js.Some(state.Providers[0])
	case len(state.Providers) > 1:
		c.Providers = js.Some(state.Providers)
	}
	if !state.Available {
		c.BlockedReason = js.Some(state.BlockedBy)
		return c
	}
	c.Available, c.Queue = true, js.Some(true)
	c.RemainingBudgetUSD = js.Some(round2(max(0, state.RemainingUSD)))
	return c
}

// capabilitySafe is getChatCapabilitySafe.
func capabilitySafe(ctx context.Context, userID string) Capability {
	state, err := gateState(ctx, userID)
	if err != nil {
		report.Error(ctx, err, report.Job("chat-capability"))
		return Capability{}
	}
	return toCapability(state)
}

// ClaudeCapabilities is getClaudeCapabilitiesSafe: the task capability with the
// chat capability inside, from one read of gates and spend.
func ClaudeCapabilities(ctx context.Context, userID string) any {
	states, err := claude.GateStatesFor(ctx, userID, []claude.GateMinimum{claude.MinTaskCall, minChatCall})
	if err != nil {
		report.Error(ctx, err, report.Job("claude-capability"))
		return js.NewObject("available", false, "chat", Capability{})
	}
	out := js.NewObject("available", false)
	if states[0].Available {
		out.Set("available", true).Set("remainingBudgetUsd", round2(max(0, states[0].RemainingUSD)))
	}
	return out.Set("chat", toCapability(states[1]))
}
