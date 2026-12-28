package recaps

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func viewer(e *web.Event, userID string) Viewer {
	return Viewer{userID, e.Locals.User.IsAdmin}
}

func year(e *web.Event) (int, *zod.Error) {
	params, invalid := zod.ParseInto[struct {
		Year int `json:"year"`
	}]("recapYearSchema", js.NewObject("year", e.Params["year"]))
	if invalid != nil {
		return 0, invalid
	}
	return params.Year, nil
}

func Routes(r *web.Router) {
	r.Handle("/api/recaps", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			listed, err := List(e.Ctx(), viewer(e, userID))
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("recaps", listed)), nil
		}),
	})

	r.Handle("/api/recaps/[year]", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			y, invalid := year(e)
			if invalid != nil {
				return api.Invalid(invalid), nil
			}
			result, err := Get(e.Ctx(), viewer(e, userID), y)
			if err != nil {
				return nil, err
			}
			if result == nil {
				return api.NotFound("Year in review"), nil
			}
			return web.JSON(result), nil
		}),
		PATCH: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			y, invalid := year(e)
			if invalid != nil {
				return api.Invalid(invalid), nil
			}
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			data, invalid := zod.ParseInto[struct {
				ShareItems []string `json:"shareItems"`
			}]("recapUpdateSchema", body)
			if invalid != nil {
				return api.Invalid(invalid), nil
			}
			chosen := []string{}
			for _, item := range data.ShareItems {
				if !slices.Contains(chosen, item) {
					chosen = append(chosen, item)
				}
			}
			saved, err := UpdateShare(e.Ctx(), userID, y, chosen)
			if err != nil {
				return nil, err
			}
			if saved == nil {
				return api.NotFound("Year in review"), nil
			}
			return web.JSON(js.NewObject("shareItems", *saved)), nil
		}),
	})
}
