package admin

import (
	"context"
	"errors"
	"slices"
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type longPromptView struct {
	AboveTokens   int     `json:"aboveTokens"`
	InputPerMtok  float64 `json:"inputUsdPerMtok"`
	OutputPerMtok float64 `json:"outputUsdPerMtok"`
	CacheRead     float64 `json:"cacheReadUsdPerMtok"`
	CacheWrite    float64 `json:"cacheWriteUsdPerMtok"`
}

// AIModel is AdminAiModelView.
type AIModel struct {
	ID               string          `json:"id"`
	Provider         string          `json:"provider"`
	ProviderModel    string          `json:"providerModel"`
	Label            string          `json:"label"`
	InputPerMtok     float64         `json:"inputUsdPerMtok"`
	OutputPerMtok    float64         `json:"outputUsdPerMtok"`
	CacheReadPer     float64         `json:"cacheReadUsdPerMtok"`
	CacheWritePer    float64         `json:"cacheWriteUsdPerMtok"`
	LongPrompt       *longPromptView `json:"longPrompt"`
	ContextLength    int             `json:"contextLength"`
	MaxOutputTokens  *int            `json:"maxOutputTokens"`
	SupportsTools    bool            `json:"supportsTools"`
	SupportsImages   bool            `json:"supportsImages"`
	SupportsReason   bool            `json:"supportsReasoning"`
	Enabled          bool            `json:"enabled"`
	PricesOverridden bool            `json:"pricesOverridden"`
	UsedBy           float64         `json:"usedBy"`
	IsDefault        bool            `json:"isDefault"`
	PricesUpdatedAt  string          `json:"pricesUpdatedAt"`
	CreatedAt        string          `json:"createdAt"`
	UpdatedAt        string          `json:"updatedAt"`
}

// AIModelPatch is what an admin changes of a model; nil keeps a field.
type AIModelPatch struct {
	Enabled       *bool    `json:"enabled"`
	Label         *string  `json:"label"`
	InputPerMtok  *float64 `json:"inputUsdPerMtok"`
	OutputPerMtok *float64 `json:"outputUsdPerMtok"`
	CacheReadPer  *float64 `json:"cacheReadUsdPerMtok"`
	CacheWritePer *float64 `json:"cacheWriteUsdPerMtok"`
}

func auditSnapshot(row *db.AIModelsRow) *js.Object {
	return js.NewObject(
		"id", row.ID,
		"label", row.Label,
		"enabled", row.Enabled,
		"inputUsdPerMtok", row.InputUSDPerMtok,
		"outputUsdPerMtok", row.OutputUSDPerMtok,
		"cacheReadUsdPerMtok", row.CacheReadUSDPerMtok,
		"cacheWriteUsdPerMtok", row.CacheWriteUSDPerMtok,
		"pricesOverridden", row.PricesOverridden)
}

type modelUse struct {
	usedBy    float64
	isDefault bool
}

func toModelView(row *db.AIModelsRow, use modelUse) AIModel {
	view := AIModel{
		ID: row.ID, Provider: row.Provider, ProviderModel: row.ProviderModel, Label: row.Label,
		InputPerMtok: row.InputUSDPerMtok, OutputPerMtok: row.OutputUSDPerMtok,
		CacheReadPer: row.CacheReadUSDPerMtok, CacheWritePer: row.CacheWriteUSDPerMtok,
		ContextLength: row.ContextLength, MaxOutputTokens: row.MaxOutputTokens,
		SupportsTools: row.SupportsTools, SupportsImages: row.SupportsImages, SupportsReason: row.SupportsReasoning,
		Enabled: row.Enabled, PricesOverridden: row.PricesOverridden,
		UsedBy: use.usedBy, IsDefault: use.isDefault,
		PricesUpdatedAt: js.ISOString(row.PricesUpdatedAt),
		CreatedAt:       js.ISOString(row.CreatedAt),
		UpdatedAt:       js.ISOString(row.UpdatedAt),
	}
	if row.LongPromptAboveTokens != nil && row.LongInputUSDPerMtok != nil && row.LongOutputUSDPerMtok != nil &&
		row.LongCacheReadUSDPerMtok != nil && row.LongCacheWriteUSDPerMtok != nil {
		view.LongPrompt = &longPromptView{*row.LongPromptAboveTokens, *row.LongInputUSDPerMtok, *row.LongOutputUSDPerMtok,
			*row.LongCacheReadUSDPerMtok, *row.LongCacheWriteUSDPerMtok}
	}
	return view
}

// referencing is the condition on claude_access rows that list the model.
func referencing(id string) db.Frag {
	return db.Or(
		db.F("model = ?", id),
		db.F("task_model = ?", id),
		db.F("fallback_models @> ?", []string{id}),
		db.F("task_fallback_models @> ?", []string{id}))
}

func useOf(ctx context.Context, q db.Q, id string) (modelUse, error) {
	count, err := db.One[float64](ctx, q, db.F("select count(*) from claude_access where ?", referencing(id)))
	if err != nil {
		return modelUse{}, err
	}
	defaults, err := claude.DefaultModels(ctx, q)
	if err != nil {
		return modelUse{}, err
	}
	use := modelUse{isDefault: slices.Contains(defaults, id)}
	if count != nil {
		use.usedBy = *count
	}
	return use, nil
}

const inDefaultList = "This model is in the default list"

// AIModels is the answer of ListAIModels.
type AIModels struct {
	Models               []AIModel `json:"models"`
	OpenRouterConfigured bool      `json:"openRouterConfigured"`
	MinContextTokens     int       `json:"minContextTokens"`
}

// ListAIModels is listAiModels.
func ListAIModels(ctx context.Context) (*AIModels, error) {
	rows, err := db.All[db.AIModelsRow](ctx, app.DB(), db.F(
		"select ? from ai_models order by provider asc, label asc", db.AIModels.Columns("")))
	if err != nil {
		return nil, err
	}
	type use struct {
		Model *string `db:"model"`
		Count float64 `db:"count"`
	}
	uses, err := db.All[use](ctx, app.DB(), db.Raw(`
		SELECT model, count(*) AS count FROM (
			SELECT claude_access.id AS id, claude_access.model AS model FROM claude_access WHERE claude_access.model IS NOT NULL
			UNION
			SELECT claude_access.id AS id, claude_access.task_model AS model FROM claude_access WHERE claude_access.task_model IS NOT NULL
			UNION
			SELECT claude_access.id AS id, unnest(claude_access.fallback_models || claude_access.task_fallback_models) AS model FROM claude_access
		) refs GROUP BY model`))
	if err != nil {
		return nil, err
	}
	defaults, err := claude.DefaultModels(ctx, app.DB())
	if err != nil {
		return nil, err
	}
	usedBy := map[string]float64{}
	for _, u := range uses {
		if u.Model != nil {
			usedBy[*u.Model] = u.Count
		}
	}
	out := &AIModels{Models: []AIModel{}, OpenRouterConfigured: claude.OpenRouterConfigured(), MinContextTokens: claude.MinContextTokens}
	for _, row := range rows {
		out.Models = append(out.Models, toModelView(&row, modelUse{usedBy[row.ID], slices.Contains(defaults, row.ID)}))
	}
	return out, nil
}

func infoColumns(info claude.ModelInfo) *js.Object {
	o := js.NewObject(
		"label", info.Label,
		"inputUsdPerMtok", info.Pricing.Input,
		"outputUsdPerMtok", info.Pricing.Output,
		"cacheReadUsdPerMtok", info.Pricing.CacheRead,
		"cacheWriteUsdPerMtok", info.Pricing.CacheWrite,
		"longPromptAboveTokens", nil,
		"longInputUsdPerMtok", nil,
		"longOutputUsdPerMtok", nil,
		"longCacheReadUsdPerMtok", nil,
		"longCacheWriteUsdPerMtok", nil,
		"contextLength", info.ContextLength,
		"maxOutputTokens", info.MaxOutputTokens,
		"supportsTools", info.SupportsTools,
		"supportsImages", info.SupportsImages,
		"supportsReasoning", info.SupportsReasoning)
	if long := info.LongPrompt; long != nil {
		o.Set("longPromptAboveTokens", long.AboveTokens)
		o.Set("longInputUsdPerMtok", long.Input)
		o.Set("longOutputUsdPerMtok", long.Output)
		o.Set("longCacheReadUsdPerMtok", long.CacheRead)
		o.Set("longCacheWriteUsdPerMtok", long.CacheWrite)
	}
	return o
}

func writeModelAudit(ctx context.Context, tx *db.Tx, actor audit.Actor, action string, before, after *db.AIModelsRow) error {
	entry := audit.Entry{Actor: actor, Action: action}
	if before != nil {
		entry.Before = auditSnapshot(before)
	}
	if after != nil {
		entry.After = auditSnapshot(after)
	}
	return audit.Write(ctx, tx, entry)
}

// AddOpenRouterModel is addOpenRouterModel: it adds a model by slug with the
// label, prices and capabilities OpenRouter lists.
func AddOpenRouterModel(ctx context.Context, actor audit.Actor, slug string) (*AIModel, error) {
	record, err := claude.FetchOpenRouterModel(ctx, slug)
	if err != nil {
		return nil, err
	}
	info, err := claude.ToModelInfo(record)
	if err != nil {
		return nil, err
	}
	values := js.NewObject("id", claude.OpenRouterModelID(info.ID), "provider", "openrouter", "providerModel", info.ID).
		Assign(infoColumns(info)).Set("enabled", true)
	var row *db.AIModelsRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		created, err := db.One[db.AIModelsRow](ctx, tx, db.InsertInto(db.AIModels, values).Append(
			db.Raw("on conflict do nothing"), db.AIModels.Returning()))
		if err != nil {
			return err
		}
		if created == nil {
			return api.Fail(409, "This model is already in the catalog")
		}
		row = created
		return writeModelAudit(ctx, tx, actor, "ai_model.create", nil, created)
	})
	if err != nil {
		return nil, err
	}
	claude.InvalidateModelCatalog()
	view := toModelView(row, modelUse{})
	return &view, nil
}

func lockModel(ctx context.Context, tx *db.Tx, id string) (*db.AIModelsRow, error) {
	row, err := db.One[db.AIModelsRow](ctx, tx, db.F(
		"select ? from ai_models where id = ? for update", db.AIModels.Columns(""), id))
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, api.Fail(404, "Model not found")
	}
	return row, nil
}

func updateModel(ctx context.Context, tx *db.Tx, id string, set *js.Object) (*db.AIModelsRow, error) {
	return db.One[db.AIModelsRow](ctx, tx, db.F("update ai_models set ? where id = ?",
		db.UpdateSet(db.AIModels, set), id).Append(db.AIModels.Returning()))
}

func or[T any](value *T, fallback T) T {
	if value != nil {
		return *value
	}
	return fallback
}

// UpdateAIModel is updateAiModel: it enables, disables, renames or reprices a
// model; typed prices stay until the next refresh.
func UpdateAIModel(ctx context.Context, actor audit.Actor, id string, patch AIModelPatch) (*AIModel, error) {
	var (
		row     *db.AIModelsRow
		use     modelUse
		changed bool
	)
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		current, err := lockModel(ctx, tx, id)
		if err != nil {
			return err
		}
		differs := func(value *float64, stored float64) bool { return value != nil && *value != stored }
		repriced := differs(patch.InputPerMtok, current.InputUSDPerMtok) ||
			differs(patch.OutputPerMtok, current.OutputUSDPerMtok) ||
			differs(patch.CacheReadPer, current.CacheReadUSDPerMtok) ||
			differs(patch.CacheWritePer, current.CacheWriteUSDPerMtok)
		enabled := or(patch.Enabled, current.Enabled)
		label := current.Label
		if patch.Label != nil && js.Trim(*patch.Label) != "" {
			label = js.Trim(*patch.Label)
		}
		if use, err = useOf(ctx, tx, id); err != nil {
			return err
		}
		if !enabled && current.Enabled && use.isDefault {
			return api.Fail(409, inDefaultList)
		}
		if !repriced && enabled == current.Enabled && label == current.Label {
			row = current
			return nil
		}
		set := js.NewObject(
			"enabled", enabled,
			"label", label,
			"inputUsdPerMtok", or(patch.InputPerMtok, current.InputUSDPerMtok),
			"outputUsdPerMtok", or(patch.OutputPerMtok, current.OutputUSDPerMtok),
			"cacheReadUsdPerMtok", or(patch.CacheReadPer, current.CacheReadUSDPerMtok),
			"cacheWriteUsdPerMtok", or(patch.CacheWritePer, current.CacheWriteUSDPerMtok),
			"updatedAt", clock.Now())
		if repriced {
			set.Set("pricesOverridden", true).Set("pricesUpdatedAt", clock.Now())
		}
		if row, err = updateModel(ctx, tx, id, set); err != nil {
			return err
		}
		changed = true
		return writeModelAudit(ctx, tx, actor, "ai_model.update", current, row)
	})
	if err != nil {
		return nil, err
	}
	if changed {
		claude.InvalidateModelCatalog()
	}
	view := toModelView(row, use)
	return &view, nil
}

// RefreshAIModel is refreshAiModel: it reloads label, prices and capabilities
// from OpenRouter, and refuses when the model no longer qualifies.
func RefreshAIModel(ctx context.Context, actor audit.Actor, id string) (*AIModel, error) {
	existing, err := db.One[db.AIModelsRow](ctx, app.DB(), db.F(
		"select ? from ai_models where id = ?", db.AIModels.Columns(""), id))
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, api.Fail(404, "Model not found")
	}
	var info claude.ModelInfo
	record, err := claude.FetchOpenRouterModel(ctx, existing.ProviderModel)
	if err == nil {
		info, err = claude.ToModelInfo(record)
	}
	if err != nil {
		var refused *api.Error
		if errors.As(err, &refused) && refused.Status == 400 {
			return nil, api.Fail(409, refused.Message+"; the stored model was left unchanged")
		}
		return nil, err
	}
	var (
		row *db.AIModelsRow
		use modelUse
	)
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		current, err := lockModel(ctx, tx, id)
		if err != nil {
			return err
		}
		set := infoColumns(info).Set("pricesOverridden", false).Set("pricesUpdatedAt", clock.Now()).Set("updatedAt", clock.Now())
		if row, err = updateModel(ctx, tx, id, set); err != nil {
			return err
		}
		if err := writeModelAudit(ctx, tx, actor, "ai_model.update", current, row); err != nil {
			return err
		}
		use, err = useOf(ctx, tx, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	claude.InvalidateModelCatalog()
	view := toModelView(row, use)
	return &view, nil
}

// DeleteAIModel is deleteAiModel: it deletes a model nobody uses, as a first
// choice or a fallback; the default list counts as a use.
func DeleteAIModel(ctx context.Context, actor audit.Actor, id string) error {
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		current, err := lockModel(ctx, tx, id)
		if err != nil {
			return err
		}
		defaults, err := claude.DefaultModels(ctx, tx)
		if err != nil {
			return err
		}
		if slices.Contains(defaults, id) {
			return api.Fail(409, inDefaultList)
		}
		users, err := db.All[string](ctx, tx, db.F("select id from claude_access where ? for update", referencing(id)))
		if err != nil {
			return err
		}
		if len(users) > 0 {
			return api.Fail(409, strconv.Itoa(len(users))+" user(s) still use this model")
		}
		if _, err := db.Exec(ctx, tx, db.F("delete from ai_models where id = ?", id)); err != nil {
			return err
		}
		return writeModelAudit(ctx, tx, actor, "ai_model.delete", current, nil)
	})
	if err != nil {
		return err
	}
	claude.InvalidateModelCatalog()
	return nil
}
