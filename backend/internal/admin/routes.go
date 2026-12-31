package admin

import (
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/accountmerge"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

type modelID struct {
	ID string `json:"id"`
}

func model(status int, m *AIModel, err error) (*web.Response, error) {
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(status, js.NewObject("model", m)), nil
}

func answer[T any](value T, err error) (*web.Response, error) {
	if err != nil {
		return nil, err
	}
	return web.JSON(value), nil
}

// Routes registers /api/admin.
func Routes(r *web.Router) {
	r.Handle("/api/admin/ai-models", web.Methods{
		GET: api.Try(func(e *web.Event) (*web.Response, error) {
			if _, err := Require(e); err != nil {
				return nil, err
			}
			return answer(ListAIModels(e.Ctx()))
		}),
		POST: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			body, err := api.Parse[struct {
				Slug string `json:"slug"`
			}](e, "adminAiModelCreateSchema")
			if err != nil {
				return nil, err
			}
			added, err := AddOpenRouterModel(e.Ctx(), actor, body.Slug)
			return model(201, added, err)
		}),
		PATCH: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			body, err := api.Parse[struct {
				ID string `json:"id"`
				AIModelPatch
			}](e, "adminAiModelUpdateSchema")
			if err != nil {
				return nil, err
			}
			updated, err := UpdateAIModel(e.Ctx(), actor, body.ID, body.AIModelPatch)
			return model(200, updated, err)
		}),
		DELETE: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			query, err := api.Check[modelID]("adminAiModelIdSchema", js.NewObject("id", e.Query().Value("id")))
			if err != nil {
				return nil, err
			}
			if err := DeleteAIModel(e.Ctx(), actor, query.ID); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/admin/ai-models/refresh", web.Methods{
		POST: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			body, err := api.Parse[modelID](e, "adminAiModelIdSchema")
			if err != nil {
				return nil, err
			}
			refreshed, err := RefreshAIModel(e.Ctx(), actor, body.ID)
			return model(200, refreshed, err)
		}),
	})

	r.Handle("/api/admin/claude", web.Methods{
		GET: api.Try(func(e *web.Event) (*web.Response, error) {
			if _, err := Require(e); err != nil {
				return nil, err
			}
			return answer(ClaudeOverview(e.Ctx()))
		}),
		PATCH: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			body, err := api.Parse[struct {
				Enabled             *bool    `json:"enabled"`
				DefaultModels       []string `json:"defaultModels"`
				ChatMaxOutputTokens *float64 `json:"chatMaxOutputTokens"`
			}](e, "adminClaudeSettingsUpdateSchema")
			if err != nil {
				return nil, err
			}
			ctx := e.Ctx()
			if body.ChatMaxOutputTokens != nil {
				if err := claude.SetChatMaxOutputTokens(ctx, actor, *body.ChatMaxOutputTokens); err != nil {
					return nil, err
				}
			}
			changed := false
			if body.DefaultModels != nil {
				if changed, err = claude.SetDefaultModels(ctx, actor, body.DefaultModels); err != nil {
					return nil, err
				}
			}
			if body.Enabled != nil {
				switched, err := claude.SetEnabled(ctx, actor, *body.Enabled)
				if err != nil {
					return nil, err
				}
				changed = changed || switched
			}
			if changed {
				claude.EmitAccessChanged(claude.AccessChange{})
			}
			enabled, err := claude.Enabled(ctx, app.DB())
			if err != nil {
				return nil, err
			}
			defaults, err := claude.DefaultModels(ctx, app.DB())
			if err != nil {
				return nil, err
			}
			chatMaxOutputTokens, err := claude.ChatMaxOutputTokens(ctx, app.DB())
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("enabled", enabled, "defaultModels", defaults,
				"chatMaxOutputTokens", chatMaxOutputTokens)), nil
		}),
	})

	r.Handle("/api/admin/users", web.Methods{
		GET: api.Try(func(e *web.Event) (*web.Response, error) {
			if _, err := Require(e); err != nil {
				return nil, err
			}
			query := js.NewObject()
			for _, key := range []string{"q", "access", "sort", "order", "limit", "offset"} {
				var value any
				if e.Query().Has(key) {
					value = e.Query().Value(key)
				}
				query.Set(key, value)
			}
			options, err := api.Check[UserListOptions]("adminUserListQuerySchema", query)
			if err != nil {
				return nil, err
			}
			return answer(ListUsers(e.Ctx(), options))
		}),
	})

	r.Handle("/api/admin/users/[id]", web.Methods{
		GET: api.Try(func(e *web.Event) (*web.Response, error) {
			if _, err := Require(e); err != nil {
				return nil, err
			}
			id, err := api.UUID(e.Params["id"])
			if err != nil {
				return nil, err
			}
			var days any
			if e.Query().Has("days") {
				days = e.Query().Value("days")
			}
			query, err := api.Check[struct {
				Days int `json:"days"`
			}]("adminUserDetailQuerySchema", js.NewObject("days", days))
			if err != nil {
				return nil, err
			}
			return answer(GetUserDetail(e.Ctx(), id, query.Days))
		}),
	})

	r.Handle("/api/admin/users/[id]/claude-access", web.Methods{
		PATCH: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			id, err := api.UUID(e.Params["id"])
			if err != nil {
				return nil, err
			}
			patch, err := api.Parse[AccessPatch](e, "adminClaudeAccessUpdateSchema")
			if err != nil {
				return nil, err
			}
			access, err := UpdateClaudeAccess(e.Ctx(), actor, id, patch)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("access", access)), nil
		}),
	})

	r.Handle("/api/admin/users/[id]/merge", web.Methods{
		POST: api.Try(func(e *web.Event) (*web.Response, error) {
			actor, err := RequireActor(e)
			if err != nil {
				return nil, err
			}
			id, err := api.UUID(e.Params["id"])
			if err != nil {
				return nil, err
			}
			choice, err := api.Parse[accountmerge.Choice](e, "adminUserMergeSchema")
			if err != nil {
				return nil, err
			}
			if err := signin.RequireConfirmation(e.Ctx(), e.Locals.Session); err != nil {
				var refused *signin.AuthError
				if errors.As(err, &refused) {
					return web.JSONStatus(refused.Status(), js.NewObject("error", refused.Error(), "code", refused.Code)), nil
				}
				return nil, err
			}
			if err := accountmerge.Merge(e.Ctx(), actor, id, choice); err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("ok", true)), nil
		}),
	})
}
