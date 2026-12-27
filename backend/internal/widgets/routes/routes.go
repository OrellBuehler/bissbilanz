// Package routes is /api/widgets.
package routes

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func Routes(r *web.Router) {
	r.Handle("/api/widgets/installations/[id]", web.Methods{PUT: api.AccountOwner(put), DELETE: api.Try(remove)})

	r.Handle("/api/widgets/installations/[id]/token", web.Methods{
		POST: api.AccountOwner(func(e *web.Event, userID string) (*web.Response, error) {
			id, err := api.UUID(e.Params["id"])
			if err != nil {
				return nil, err
			}
			if err := api.RateLimit("widgets:token:"+userID, 10, 3_600_000); err != nil {
				return nil, err
			}
			tokens, err := widgets.MintAccess(e.Ctx(), userID, id, e.Locals.TokenFamilyID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("access_token", tokens.AccessToken, "refresh_token", tokens.RefreshToken,
				"token_type", "Bearer", "expires_in", auth.AccessTokenLifetime.Seconds())), nil
		}),
	})

	r.Handle("/api/widgets/summary", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			var date *string
			if e.Query().Has("date") {
				day, err := api.Date(e.Query().Value("date"), "date")
				if err != nil {
					return nil, err
				}
				date = &day
			}
			out, err := summary(e.Ctx(), userID, date)
			if err != nil {
				return nil, err
			}
			return web.JSON(out), nil
		}),
	})
}

func put(e *web.Event, userID string) (*web.Response, error) {
	id, err := api.UUID(e.Params["id"])
	if err != nil {
		return nil, err
	}
	// An app registers when its token changes and once a day.
	if err := api.RateLimit("widgets:installation:"+userID, 30, 3_600_000); err != nil {
		return nil, err
	}
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	input, invalid := zod.ParseInto[*js.Object]("widgetInstallationUpsertSchema", body)
	if invalid != nil {
		return nil, &api.Error{Status: 400, Message: "Invalid request body", Details: invalid.Flatten().Get("fieldErrors")}
	}
	row, err := widgets.Save(e.Ctx(), userID, id, input, e.Locals.TokenFamilyID)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("installationId", row.InstallationID, "hasPushToken", row.PushToken != nil,
		"pushEnabled", widgets.Config() != nil)), nil
}

// remove is what the app calls on sign-out. A widget extension token may remove
// only the installation it was minted for: after a sign-out the app could not
// report (offline, an expired session), it keeps that narrow credential until
// this succeeds.
func remove(e *web.Event) (*web.Response, error) {
	widget := slices.Contains(e.Locals.TokenScopes, auth.ScopeWidgets)
	userID, err := api.UserID(e)
	if err == nil && !widget && !api.HasAccountAccess(e) {
		err = api.Fail(403, "This action is not available to this token")
	}
	if err != nil {
		return nil, err
	}
	id, err := api.UUID(e.Params["id"])
	if err != nil {
		return nil, err
	}
	family := ""
	if widget {
		if family = e.Locals.TokenFamilyID; family == "" {
			return nil, api.Fail(403, "This action is not available to this token")
		}
	}
	if err := widgets.Delete(e.Ctx(), userID, id, family); err != nil {
		return nil, err
	}
	return web.NoContent(), nil
}
