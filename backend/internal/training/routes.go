package training

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	area(r, "sessions", Session, Sessions)
	area(r, "plans", Plan, all(Plan, "plans", "name asc, id asc"))
	area(r, "goals", Goal, all(Goal, "goals", "start_date desc, updated_at desc, id desc"))
	area(r, "exercises", Exercise, all(Exercise, "exercises", "name asc, id asc"))
	area(r, "measurements", Measurement, all(Measurement, "measurements", "date desc, id desc"))
}

type lister func(ctx context.Context, userID string, query *js.Object) ([]byte, error)

func all(k *Kind, key, order string) lister {
	return func(ctx context.Context, userID string, _ *js.Object) ([]byte, error) {
		return k.All(ctx, userID, key, order)
	}
}

func area(r *web.Router, path string, k *Kind, list lister) {
	r.Handle("/api/training/"+path, web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := list(e.Ctx(), userID, e.Query().Object())
			if err != nil {
				return nil, err
			}
			return web.RawJSON(200, body), nil
		}),
	})

	r.Handle("/api/training/"+path+"/[id]", web.Methods{
		PUT: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			row, err := k.Upsert(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond(k.key, row, r.EditedAt, k.resource), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), k.Table, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if stale {
				return lww.Conflict(), nil
			}
			deleted, err := k.Delete(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if !deleted {
				return api.NotFound(k.resource), nil
			}
			return web.NoContent(), nil
		}),
	})
}
