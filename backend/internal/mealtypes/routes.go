package mealtypes

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/meal-types", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			mealTypes, err := List(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("mealTypes", mealTypes)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			mealType, err := Create(e.Ctx(), userID, body)
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("mealType", mealType)), nil
		}),
	})

	r.Handle("/api/meal-types/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			mealType, err := Update(e.Ctx(), r.UserID, r.ID, body)
			if err != nil {
				return nil, err
			}
			if mealType == nil {
				return api.NotFound("Meal type"), nil
			}
			return web.JSON(js.NewObject("mealType", mealType)), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			if err := Delete(e.Ctx(), r.UserID, r.ID); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})
}
