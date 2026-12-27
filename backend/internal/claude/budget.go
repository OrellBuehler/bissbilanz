package claude

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const epsilon = 1e-9

// ReserveInput is what a call reserves; "" ids are stored as null.
type ReserveInput struct {
	UserID, Feature, Model       string
	AITaskID, ChatConversationID string
	ReservedUSD                  float64
	RequireClaudeProcessor       bool
}

type access struct {
	Enabled          bool     `db:"enabled"`
	MonthlyBudgetUSD *float64 `db:"monthly_budget_usd"`
}

func orNull(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// ReserveCall is reserveCall: under the budget lock it checks the gates and the
// budgets and stores the reservation, whose id it returns.
func ReserveCall(ctx context.Context, in ReserveInput) (id string, err error) {
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.F("SELECT pg_advisory_xact_lock(?)", config.BudgetLockKey)); err != nil {
			return err
		}
		if enabled, err := Enabled(ctx, tx); err != nil {
			return err
		} else if !enabled {
			return &GateError{Code: Disabled}
		}
		own, err := db.One[access](ctx, tx, db.F(
			"select enabled, monthly_budget_usd from claude_access where user_id = ?", in.UserID))
		if err != nil {
			return err
		}
		if own == nil || !own.Enabled {
			return &GateError{Code: NoAccess}
		}
		if in.RequireClaudeProcessor {
			if err := assertProcessor(ctx, tx, in.UserID); err != nil {
				return err
			}
		}
		user, err := MonthSpend(ctx, tx, in.UserID)
		if err != nil {
			return err
		}
		if user.SpendUSD+in.ReservedUSD > EffectiveUserBudgetUSD(own.MonthlyBudgetUSD)+epsilon {
			return &GateError{Code: UserBudgetExhausted, RequiredUSD: &in.ReservedUSD}
		}
		global, err := MonthSpend(ctx, tx, "")
		if err != nil {
			return err
		}
		if global.SpendUSD+in.ReservedUSD > app.Config().Claude.GlobalMonthlyBudgetUSD+epsilon {
			return &GateError{Code: GlobalBudgetExhausted, RequiredUSD: &in.ReservedUSD}
		}
		row, err := db.One[string](ctx, tx, db.InsertInto(db.ClaudeUsage, js.NewObject(
			"userId", in.UserID,
			"feature", in.Feature,
			"model", in.Model,
			"status", "reserved",
			"reservedUsd", in.ReservedUSD,
			"aiTaskId", orNull(in.AITaskID),
			"chatConversationId", orNull(in.ChatConversationID))).Append(db.Raw(`returning "id"`)))
		if err != nil {
			return err
		}
		if row == nil {
			return errors.New("Failed to reserve Claude usage")
		}
		id = *row
		return nil
	})
	return id, err
}

func assertProcessor(ctx context.Context, q db.Q, userID string) error {
	processor, err := db.One[*string](ctx, q, db.F(
		"select ai_task_processor from user_preferences where user_id = ?", userID))
	if err != nil {
		return err
	}
	if processor == nil || *processor == nil || **processor != "claude" {
		return ErrProcessorChanged
	}
	return nil
}

// Settlement is the outcome of a reserved call. The token counts are numbers, or
// nil for 0.
type Settlement struct {
	// Status is succeeded or failed.
	Status  string
	CostUSD float64
	Model   string

	InputTokens, OutputTokens                      any
	CacheReadInputTokens, CacheCreationInputTokens any

	ErrorCode string
	RequestID *string
}

func orZero(v any) any {
	if js.IsNullish(v) {
		return 0.0
	}
	return v
}

// SettleCall is settleCall.
func SettleCall(ctx context.Context, usageID string, s Settlement) error {
	set := js.NewObject(
		"status", s.Status,
		"costUsd", s.CostUSD,
		"inputTokens", orZero(s.InputTokens),
		"outputTokens", orZero(s.OutputTokens),
		"cacheReadInputTokens", orZero(s.CacheReadInputTokens),
		"cacheCreationInputTokens", orZero(s.CacheCreationInputTokens),
		"errorCode", orNull(s.ErrorCode),
		"requestId", s.RequestID,
		"settledAt", db.Raw("now()"))
	if s.Model != "" {
		set.Set("model", s.Model)
	}
	_, err := db.Exec(ctx, app.DB(), db.F("update claude_usage set ? where id = ?",
		db.UpdateSet(db.ClaudeUsage, set), usageID))
	return err
}

// AbandonStaleReservations is abandonStaleReservations.
func AbandonStaleReservations(ctx context.Context) (int, error) {
	rows, err := db.All[string](ctx, app.DB(), db.F(`
		update claude_usage set status = ?, cost_usd = reserved_usd, settled_at = now()
		where claude_usage.status = ? and claude_usage.created_at < now() - make_interval(mins => ?)
		returning id`, "abandoned", "reserved", config.StaleReservationMinutes))
	return len(rows), err
}
