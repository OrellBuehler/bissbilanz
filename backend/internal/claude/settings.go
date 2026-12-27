package claude

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const enabledKey = "claude_enabled"

// Enabled is getClaudeEnabled: the server-wide switch.
func Enabled(ctx context.Context, q db.Q) (bool, error) {
	enabled, err := db.One[bool](ctx, q, db.F(
		`select value = 'true'::jsonb as enabled from app_settings where key = ?`, enabledKey))
	return enabled != nil && *enabled, err
}

// SetEnabled is setClaudeEnabled; it reports whether anything changed.
func SetEnabled(ctx context.Context, actor audit.Actor, enabled bool) (changed bool, err error) {
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		// A missing row means off, so seeding it as false changes nothing; it only
		// gives FOR UPDATE a row to lock.
		if _, err := db.Exec(ctx, tx, db.InsertInto(db.AppSettings,
			js.NewObject("key", enabledKey, "value", false)).Append(db.Raw("on conflict do nothing"))); err != nil {
			return err
		}
		current, err := db.One[bool](ctx, tx, db.F(
			`select value = 'true'::jsonb as enabled from app_settings where key = ? for update`, enabledKey))
		if err != nil {
			return err
		}
		before := current != nil && *current
		if before == enabled {
			return nil
		}
		if _, err := db.Exec(ctx, tx, db.F("update app_settings set ? where key = ?",
			db.UpdateSet(db.AppSettings, js.NewObject("value", enabled, "updatedBy", actor.UserID, "updatedAt", db.Raw("now()"))),
			enabledKey)); err != nil {
			return err
		}
		changed = true
		return audit.Write(ctx, tx, audit.Entry{
			Actor: actor, Action: "settings.claude_enabled",
			Before: js.NewObject("enabled", before), After: js.NewObject("enabled", enabled),
		})
	})
	return changed, err
}
