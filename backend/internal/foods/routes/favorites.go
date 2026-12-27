package routes

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func favoriteRoutes(r *web.Router) {
	r.Handle("/api/favorites", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			kind := e.Query().Value("type")
			pagination, err := paginate(e, "paginationSchema")
			if err != nil {
				return nil, err
			}
			body := js.NewObject()
			if kind != "recipes" {
				list, err := foods.ListFavoriteFoods(e.Ctx(), userID, pagination.Limit)
				if err != nil {
					return nil, err
				}
				body.Set("foods", list)
			}
			if kind != "foods" {
				list, err := foods.ListFavoriteRecipes(e.Ctx(), userID, pagination.Limit)
				if err != nil {
					return nil, err
				}
				body.Set("recipes", list)
			}
			return web.JSON(body), nil
		}),
	})
}
