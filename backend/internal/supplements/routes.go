package supplements

import (
	"errors"
	"regexp"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

var checklistDate = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func today(e *web.Event, userID string) (string, error) {
	zone, err := preferences.UserTimeZone(e.Ctx(), userID)
	if err != nil {
		return "", err
	}
	return dates.Today(zone)
}

func checklist(e *web.Event, userID, date string) (*web.Response, error) {
	items, err := Checklist(e.Ctx(), userID, date)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("checklist", items, "date", date)), nil
}

// unlog is unlogSupplementOnDate.
func unlog(e *web.Event, r api.Resource, value string) (*web.Response, error) {
	date, err := api.Date(value, "date")
	if err != nil {
		return nil, err
	}
	if err := Unlog(e.Ctx(), r.UserID, r.ID, date); err != nil {
		return nil, err
	}
	return web.NoContent(), nil
}

func Routes(r *web.Router) {
	r.Handle("/api/supplements", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			all := e.Query().Value("all") == "true"
			supplements, err := List(e.Ctx(), userID, !all)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("supplements", supplements)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			supplement, err := Create(e.Ctx(), userID, body, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("supplement", supplement)), nil
		}),
	})

	r.Handle("/api/supplements/today", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date, err := today(e, userID)
			if err != nil {
				return nil, err
			}
			return checklist(e, userID, date)
		}),
	})

	r.Handle("/api/supplements/history", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			from, err := api.Date(e.Query().Value("from"), "from")
			if err != nil {
				return nil, err
			}
			to, err := api.Date(e.Query().Value("to"), "to")
			if err != nil {
				return nil, err
			}
			history, err := LogsForRange(e.Ctx(), userID, from, to)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("history", history)), nil
		}),
	})

	r.Handle("/api/supplements/[date]/checklist", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date := e.Params["date"]
			if !checklistDate.MatchString(date) {
				return web.JSONStatus(400, api.ErrorBody("Invalid date format")), nil
			}
			return checklist(e, userID, date)
		}),
	})

	r.Handle("/api/supplements/[id]", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			supplement, err := Get(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if supplement == nil {
				return api.NotFound("Supplement"), nil
			}
			return web.JSON(js.NewObject("supplement", supplement)), nil
		}),
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			supplement, err := Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
			if err != nil {
				return nil, err
			}
			return lww.Respond("supplement", supplement, r.EditedAt, "Supplement"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			stale, err := lww.IsStaleDelete(e.Ctx(), db.Supplements, r.ID, r.UserID, r.EditedAt)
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

	r.Handle("/api/supplements/[id]/log", web.Methods{
		POST: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			// A body that is no JSON counts as an empty one.
			body, err := api.Body(e)
			if err != nil {
				body = js.NewObject()
			}
			data, err := api.Check[struct {
				Date *string `json:"date"`
			}]("supplementLogSchema", body)
			if err != nil {
				return nil, err
			}
			var date string
			if data.Date != nil {
				date = *data.Date
			} else if date, err = today(e, r.UserID); err != nil {
				return nil, err
			}
			taken, err := Log(e.Ctx(), r.UserID, r.ID, date)
			if errors.Is(err, ErrNotFound) {
				return api.NotFound("Supplement"), nil
			}
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("log", taken)), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			return unlog(e, r, e.Query().Value("date"))
		}),
	})

	r.Handle("/api/supplements/[id]/log/[date]", web.Methods{
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			return unlog(e, r, e.Params["date"])
		}),
	})
}
