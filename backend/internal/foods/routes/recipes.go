package routes

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func recipeRoutes(r *web.Router) {
	r.Handle("/api/recipes", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			pagination, err := paginate(e, "paginationSchema")
			if err != nil {
				return nil, err
			}
			query := e.Query()
			options := foods.ListRecipesOptions{Offset: pagination.Offset, Query: query.Value("q")}
			if query.Has("limit") {
				options.Limit = &pagination.Limit
			}
			if options.MinLabels, err = minLabels(e); err != nil {
				return nil, err
			}
			list, err := foods.ListRecipes(e.Ctx(), userID, options)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("recipes", list.Items, "total", list.Total)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			created, err := foods.CreateRecipe(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			recipe, err := foods.GetRecipe(e.Ctx(), userID, created.ID)
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("recipe", recipe)), nil
		}),
	})

	r.Handle("/api/recipes/[id]", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			recipe, err := foods.GetRecipe(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if recipe == nil {
				return api.NotFound("Recipe"), nil
			}
			return web.JSON(js.NewObject("recipe", recipe)), nil
		}),
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			updated, err := foods.UpdateRecipe(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			var recipe *foods.Recipe
			if updated != nil {
				if recipe, err = foods.GetRecipe(e.Ctx(), r.UserID, r.ID); err != nil {
					return nil, err
				}
			}
			return lww.Respond("recipe", recipe, r.EditedAt, "Recipe"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			lost, err := stale(e, db.Recipes, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if lost {
				return lww.Conflict(), nil
			}
			result, err := foods.DeleteRecipe(e.Ctx(), r.UserID, r.ID, e.Query().Value("force") == "true")
			if err != nil {
				return nil, err
			}
			return deleted(result), nil
		}),
	})

	r.Handle("/api/recipes/[id]/labels", labelRoutes(foods.RecipeSubject, "recipeLabelsSetSchema", "Recipe"))

	r.Handle("/api/recipes/[id]/usage", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			usage, err := foods.RecipeUsage(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if usage == nil {
				return api.NotFound("Recipe"), nil
			}
			return web.JSON(usage), nil
		}),
	})

	r.Handle("/api/recipes/labels", web.Methods{POST: labelBatch(foods.RecipeSubject, "recipeLabelsBatchSchema")})
}
