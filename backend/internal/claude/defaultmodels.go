package claude

import (
	"bytes"
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const defaultModelsKey = "claude_default_models"

type settingValue struct {
	Value any `db:"value"`
}

func parseModels(value any) []string {
	out := []string{}
	list, _ := value.([]any)
	for _, item := range list {
		if id, ok := item.(string); ok && id != "" {
			out = append(out, id)
		}
	}
	return out
}

func fromSetting(models []string) []string {
	if len(models) > 0 {
		return models
	}
	return []string{app.Config().Claude.Model}
}

// DefaultModels is getDefaultModels: the models of users without a list of their
// own, in order: the admin's list, else CLAUDE_MODEL.
func DefaultModels(ctx context.Context, q db.Q) ([]string, error) {
	row, err := db.One[settingValue](ctx, q, db.F("select value from app_settings where key = ?", defaultModelsKey))
	if err != nil {
		return nil, err
	}
	var value any
	if row != nil {
		value = row.Value
	}
	return fromSetting(parseModels(value)), nil
}

// SetDefaultModels is setDefaultModels; it reports whether anything changed.
func SetDefaultModels(ctx context.Context, actor audit.Actor, models []string) (changed bool, err error) {
	next := []string{}
	for _, id := range models {
		if !slices.Contains(next, id) {
			next = append(next, id)
		}
	}
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		// An empty list reads as CLAUDE_MODEL, so seeding it changes nothing; it
		// only gives FOR UPDATE a row to lock.
		if _, err := db.Exec(ctx, tx, db.InsertInto(db.AppSettings,
			js.NewObject("key", defaultModelsKey, "value", []any{})).Append(db.Raw("on conflict do nothing"))); err != nil {
			return err
		}
		current, err := db.One[settingValue](ctx, tx, db.F(
			"select value from app_settings where key = ? for update", defaultModelsKey))
		if err != nil {
			return err
		}
		var value any
		if current != nil {
			value = current.Value
		}
		stored := parseModels(value)
		if bytes.Equal(js.Stringify(stored), js.Stringify(next)) {
			return nil
		}
		var added []string
		for _, id := range next {
			if !slices.Contains(stored, id) {
				added = append(added, id)
			}
		}
		if err := AssertAssignable(ctx, tx, added); err != nil {
			return err
		}
		if _, err := db.Exec(ctx, tx, db.F("update app_settings set ? where key = ?",
			db.UpdateSet(db.AppSettings, js.NewObject("value", next, "updatedBy", actor.UserID, "updatedAt", db.Raw("now()"))),
			defaultModelsKey)); err != nil {
			return err
		}
		changed = true
		return audit.Write(ctx, tx, audit.Entry{
			Actor: actor, Action: "settings.claude_models",
			Before: js.NewObject("models", fromSetting(stored)), After: js.NewObject("models", next),
		})
	})
	return changed, err
}

// AssertAssignable is assertAssignable: it refuses an OpenRouter model that is
// not in the catalog or not enabled. The rows stay locked until commit, so none
// can be disabled or deleted meanwhile.
func AssertAssignable(ctx context.Context, tx *db.Tx, ids []string) error {
	sorted := slices.Clone(ids)
	slices.SortStableFunc(sorted, js.Compare)
	for _, id := range sorted {
		if ProviderOf(id) != OpenRouter {
			continue
		}
		enabled, err := db.One[bool](ctx, tx, db.F("select enabled from ai_models where id = ? for share", id))
		if err != nil {
			return err
		}
		if enabled == nil || !*enabled {
			return api.Fail(400, "Unknown model")
		}
	}
	return nil
}
