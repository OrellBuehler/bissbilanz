package weight

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/weight", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			from, to := e.Query().Value("from"), e.Query().Value("to")
			if from != "" && to != "" {
				if _, err := api.Date(from, "from"); err != nil {
					return nil, err
				}
				if _, err := api.Date(to, "to"); err != nil {
					return nil, err
				}
				data, err := WithTrend(e.Ctx(), userID, from, to)
				if err != nil {
					return nil, err
				}
				return web.JSON(js.NewObject("data", data)), nil
			}
			entries, err := List(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("entries", entries)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			entry, err := Create(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("entry", entry)), nil
		}),
	})

	r.Handle("/api/weight/latest", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			entry, err := Latest(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("entry", entry)), nil
		}),
	})

	r.Handle("/api/weight/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			entry, err := Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("entry", entry, r.EditedAt, "Weight entry"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.WeightEntries, r.ID, r.UserID, r.EditedAt)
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
				return api.NotFound("Weight entry"), nil
			}
			return web.NoContent(), nil
		}),
	})
}
