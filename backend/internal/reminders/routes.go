package reminders

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/reminders", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			reminders, err := List(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("reminders", reminders)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			reminder, err := Create(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("reminder", reminder)), nil
		}),
	})

	r.Handle("/api/reminders/[id]", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			reminder, err := Get(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if reminder == nil {
				return api.NotFound("Reminder"), nil
			}
			return web.JSON(js.NewObject("reminder", reminder)), nil
		}),
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			reminder, err := Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("reminder", reminder, r.EditedAt, "Reminder"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.Reminders, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if stale {
				return lww.Conflict(), nil
			}
			if err := Delete(e.Ctx(), r.UserID, r.ID); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})
}
