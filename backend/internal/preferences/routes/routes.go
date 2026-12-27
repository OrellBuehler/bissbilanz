// Package routes is /api/preferences.
package routes

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/hooks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// ClaudeCapabilities is getClaudeCapabilitiesSafe, which the assistant's port
// sets. Until then every server answers like one without a model key.
var ClaudeCapabilities = func(ctx context.Context, userID string) any {
	return js.NewObject("available", false,
		"chat", js.NewObject("available", false, "blockedReason", "not_configured"))
}

func Routes(r *web.Router) {
	r.Handle("/api/preferences", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			stored, err := preferences.Get(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			claude := ClaudeCapabilities(e.Ctx(), userID)
			if stored == nil {
				return web.JSON(js.NewObject("preferences", preferences.Default(), "claude", claude)), nil
			}
			return web.JSON(js.NewObject("preferences", stored, "claude", claude)), nil
		}),
		PATCH: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			editedAt := api.EditedAt(e)
			updated, err := preferences.Update(e.Ctx(), userID, body, editedAt)
			if err != nil {
				return nil, err
			}
			if updated != nil && hooks.ChangesWidgetGoals(body) {
				hooks.NotifyWidgets(userID, e.Locals.TokenFamilyID)
			}
			return lww.Respond("preferences", updated, editedAt, "Preferences"), nil
		}),
	})
}
