package routes

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// daysBetween is daysBetween of $lib/utils/dates; false stands for NaN.
func daysBetween(start, end string) (float64, bool) {
	from, ok := js.ParseDate(start + "T00:00:00Z")
	to, ok2 := js.ParseDate(end + "T00:00:00Z")
	return js.Round((js.Millis(to) - js.Millis(from)) / 86_400_000), ok && ok2
}

func entryRoutes(r *web.Router) {
	r.Handle("/api/entries", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			date := e.Query().Value("date")
			if date == "" {
				return web.JSONStatus(400, api.ErrorBody("Missing date parameter")), nil
			}
			if !datePattern.MatchString(date) {
				return web.JSONStatus(400, api.ErrorBody("Invalid date format, expected YYYY-MM-DD")), nil
			}
			pagination, err := paginate(e, "paginationSchema")
			if err != nil {
				return nil, err
			}
			list, err := foods.ListByDate(e.Ctx(), userID, date, pagination.Limit, pagination.Offset)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("entries", list.Items, "total", list.Total)), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			entry, err := foods.CreateEntry(e.Ctx(), userID, body, api.EditedAt(e), foods.EntryInternal{})
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("entry", entry)), nil
		}),
	})

	r.Handle("/api/entries/[id]", web.Methods{
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			entry, err := foods.UpdateEntry(e.Ctx(), r.UserID, r.ID, body, r.EditedAt, nil)
			if err != nil {
				return nil, err
			}
			return lww.Respond("entry", entry, r.EditedAt, "Entry"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			lost, err := stale(e, db.FoodEntries, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if lost {
				return lww.Conflict(), nil
			}
			if _, err := foods.DeleteEntry(e.Ctx(), r.UserID, r.ID, nil, nil); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/entries/copy", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			from, err := api.Date(e.Query().Value("fromDate"), "fromDate")
			if err != nil {
				return nil, err
			}
			to, err := api.Date(e.Query().Value("toDate"), "toDate")
			if err != nil {
				return nil, err
			}
			entries, err := foods.CopyEntries(e.Ctx(), userID, from, to)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("entries", entries, "count", len(entries))), nil
		}),
	})

	r.Handle("/api/entries/range", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			startDate, endDate := e.Query().Value("startDate"), e.Query().Value("endDate")
			if startDate == "" || endDate == "" {
				return nil, api.Fail(400, "startDate and endDate parameters are required")
			}
			start, err := api.Date(startDate, "startDate")
			if err != nil {
				return nil, err
			}
			end, err := api.Date(endDate, "endDate")
			if err != nil {
				return nil, err
			}
			// The endpoint has no pages, so the span is bounded.
			if span, ok := daysBetween(start, end); ok {
				if span < 0 {
					return nil, api.Fail(400, "endDate must be on or after startDate")
				}
				if span > 366 {
					return nil, api.Fail(400, "Date range must not exceed 366 days")
				}
			}
			entries, err := foods.ListByDateRangeDetailed(e.Ctx(), userID, start, end)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("entries", entries)), nil
		}),
	})
}
