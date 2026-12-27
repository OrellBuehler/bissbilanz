package planner

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// respondCreate is respondUpdate with status 201.
func respondCreate[T any](e *web.Event, key string, updated *T, resource string) *web.Response {
	if updated != nil {
		return web.JSONStatus(201, js.NewObject(key, updated))
	}
	return lww.Respond(key, updated, api.EditedAt(e), resource)
}

func Routes(r *web.Router) {
	r.Handle("/api/meal-plan", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			query := js.NewObject("from", nil, "to", nil)
			for _, key := range []string{"from", "to"} {
				if value, ok := e.Query().Get(key); ok {
					query.Set(key, value)
				}
			}
			period, invalid := zod.ParseInto[struct {
				From string `json:"from"`
				To   string `json:"to"`
			}]("mealPlanRangeSchema", query)
			if invalid != nil {
				return api.Invalid(invalid), nil
			}
			meals, err := List(e.Ctx(), userID, period.From, period.To)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("meals", meals)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			meal, err := Upsert(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return respondCreate(e, "meal", meal, "Planned meal"), nil
		}),
	})

	r.Handle("/api/meal-plan/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			meal, err := Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("meal", meal, r.EditedAt, "Planned meal"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.PlannedMeals, r.ID, r.UserID, r.EditedAt)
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
				return api.NotFound("Planned meal"), nil
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/shopping", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			list, err := ShoppingList(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(list), nil
		}),
	})

	r.Handle("/api/shopping/items", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			item, err := UpsertItem(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return respondCreate(e, "item", item, "Shopping item"), nil
		}),
	})

	r.Handle("/api/shopping/items/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			item, err := UpdateItem(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("item", item, r.EditedAt, "Shopping item"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.ShoppingItems, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if stale {
				return lww.Conflict(), nil
			}
			deleted, err := DeleteItem(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if !deleted {
				return api.NotFound("Shopping item"), nil
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/shopping/prefs", web.Methods{
		PUT: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			pref, err := SetPref(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return lww.Respond("pref", pref, api.EditedAt(e), "Shopping preference"), nil
		}),
	})
}
