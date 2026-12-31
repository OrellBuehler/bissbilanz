package claude

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// MonthStartSQL is the start of the UTC calendar month, computed by Postgres; a
// call belongs to the month of its created_at.
const MonthStartSQL = `(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`

// SpentUSDSQL counts open reservations at their estimate, everything else at its
// settled cost.
const SpentUSDSQL = `coalesce(sum(CASE WHEN "claude_usage"."status" = 'reserved' THEN "claude_usage"."reserved_usd" ELSE "claude_usage"."cost_usd" END), 0)`

// MonthSpendUSDSQL is monthSpendUsdSql; userColumn is a qualified column name.
func MonthSpendUSDSQL(userColumn string) string {
	return `(SELECT ` + SpentUSDSQL + ` FROM "claude_usage" WHERE "claude_usage"."user_id" = ` + userColumn +
		` AND "claude_usage"."created_at" >= ` + MonthStartSQL + `)`
}

// MonthCallsSQL is monthCallsSql.
func MonthCallsSQL(userColumn string) string {
	return `(SELECT count(*) FROM "claude_usage" WHERE "claude_usage"."user_id" = ` + userColumn +
		` AND "claude_usage"."created_at" >= ` + MonthStartSQL + `)`
}

// Spend is what was spent this month.
type Spend struct {
	SpendUSD float64 `json:"spendUsd" db:"spend_usd"`
	Calls    float64 `json:"calls" db:"calls"`
}

// MonthSpend is getMonthSpend; without a userID it counts every user.
func MonthSpend(ctx context.Context, q db.Q, userID string) (Spend, error) {
	var mine db.Frag
	if userID != "" {
		mine = db.F("user_id = ?", userID)
	}
	row, err := db.One[Spend](ctx, q, db.F("select "+SpentUSDSQL+" as spend_usd, count(*) as calls from claude_usage ?",
		db.Where(db.Raw("created_at >= "+MonthStartSQL), mine)))
	if err != nil || row == nil {
		return Spend{}, err
	}
	return *row, nil
}

// ProviderSpend is the month's spend of one provider.
type ProviderSpend struct {
	Provider string  `json:"provider" db:"provider"`
	SpendUSD float64 `json:"spendUsd" db:"spend_usd"`
	Calls    float64 `json:"calls" db:"calls"`
}

const providerSQL = `CASE WHEN starts_with("claude_usage"."model", 'openrouter:') THEN 'openrouter' ELSE 'anthropic' END`

// MonthSpendByProvider is getMonthSpendByProvider: every provider that was
// called, in the order of Providers.
func MonthSpendByProvider(ctx context.Context, q db.Q) ([]ProviderSpend, error) {
	rows, err := db.All[ProviderSpend](ctx, q, db.Raw(
		"select "+providerSQL+" as provider, "+SpentUSDSQL+" as spend_usd, count(*) as calls from claude_usage"+
			" where claude_usage.created_at >= "+MonthStartSQL+" group by "+providerSQL))
	if err != nil {
		return nil, err
	}
	out := []ProviderSpend{}
	for _, provider := range Providers {
		for _, row := range rows {
			if row.Provider == provider {
				out = append(out, row)
			}
		}
	}
	return out, nil
}

// EffectiveUserBudgetUSD is effectiveUserBudgetUsd.
func EffectiveUserBudgetUSD(monthlyBudgetUSD *float64) float64 {
	if monthlyBudgetUSD != nil {
		return *monthlyBudgetUSD
	}
	return app.Config().Claude.DefaultUserBudgetUSD
}
