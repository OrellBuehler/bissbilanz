package fasting

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/fasts", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			o := ListOptions{From: e.Query().Value("from"), To: e.Query().Value("to")}
			if raw := e.Query().Value("limit"); raw != "" {
				if limit := js.ParseNumber(raw); !math.IsNaN(limit) && !math.IsInf(limit, 0) {
					o.Limit = &limit
				}
			}
			sessions, err := List(e.Ctx(), userID, o)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("sessions", sessions)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			editedAt := api.EditedAt(e)
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			session, err := Upsert(e.Ctx(), userID, body, editedAt)
			if err != nil {
				return nil, err
			}
			if session != nil {
				return web.JSONStatus(201, js.NewObject("session", session)), nil
			}
			return lww.Respond("session", session, editedAt, "Fasting session"), nil
		}),
	})

	r.Handle("/api/fasts/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			session, err := Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("session", session, r.EditedAt, "Fasting session"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.FastingSessions, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if stale {
				return lww.Conflict(), nil
			}
			deleted, err := Delete(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if !deleted {
				return api.NotFound("Fasting session"), nil
			}
			return web.NoContent(), nil
		}),
	})
}
