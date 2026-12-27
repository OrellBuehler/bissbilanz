package dayproperties

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Routes registers /api/day-properties and the form older clients use, with the
// date in the path.
func Routes(r *web.Router) {
	r.Handle("/api/day-properties", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date := e.Query().Value("date")
			startDate, endDate := e.Query().Value("startDate"), e.Query().Value("endDate")
			if startDate != "" && endDate != "" {
				start, err := api.Date(startDate, "startDate")
				if err != nil {
					return nil, err
				}
				end, err := api.Date(endDate, "endDate")
				if err != nil {
					return nil, err
				}
				data, err := Range(e.Ctx(), userID, start, end)
				if err != nil {
					return nil, err
				}
				return web.JSON(js.NewObject("data", data)), nil
			}
			if date == "" {
				return nil, api.Fail(400, "date parameter is required")
			}
			return get(e, userID, date)
		}),
		PUT: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			return put(e, userID, body)
		}),
		DELETE: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date := e.Query().Value("date")
			if date == "" {
				return nil, api.Fail(400, "date parameter is required")
			}
			return remove(e, userID, date)
		}),
	})

	r.Handle("/api/day-properties/[date]", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			return get(e, userID, e.Params["date"])
		}),
		PUT: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date, err := api.Date(e.Params["date"], "date")
			if err != nil {
				return nil, err
			}
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			source := js.NewObject()
			if o, ok := body.(*js.Object); ok {
				source.Assign(o)
			}
			return put(e, userID, source.Set("date", date))
		}),
		DELETE: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			return remove(e, userID, e.Params["date"])
		}),
	})
}

func get(e *web.Event, userID, value string) (*web.Response, error) {
	date, err := api.Date(value, "date")
	if err != nil {
		return nil, err
	}
	properties, err := Get(e.Ctx(), userID, date)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("properties", properties)), nil
}

func put(e *web.Event, userID string, body any) (*web.Response, error) {
	patch, invalid := zod.ParseInto[*js.Object]("dayPropertiesSetSchema", body)
	if invalid != nil {
		return nil, api.Fail(400, "Invalid request body")
	}
	editedAt := api.EditedAt(e)
	date := patch.Get("date").(string)
	properties, err := Set(e.Ctx(), userID, date, patch, editedAt)
	if err != nil {
		return nil, err
	}
	return lww.Respond("properties", properties, editedAt, "Day properties"), nil
}

func remove(e *web.Event, userID, value string) (*web.Response, error) {
	date, err := api.Date(value, "date")
	if err != nil {
		return nil, err
	}
	result, err := Delete(e.Ctx(), userID, date, api.EditedAt(e))
	if err != nil {
		return nil, err
	}
	if result == Stale {
		return lww.Conflict(), nil
	}
	return web.NoContent(), nil
}
