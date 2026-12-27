package goals

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/goals", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			goals, err := Get(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("goals", goals)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			editedAt := api.EditedAt(e)
			goals, err := Upsert(e.Ctx(), userID, body, editedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("goals", goals, editedAt, "Goals"), nil
		}),
	})
}
