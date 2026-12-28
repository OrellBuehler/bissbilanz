package enrichment

import (
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func limitRuns(userID string) error {
	return api.RateLimit("food-enrichment:"+userID, 10, api.Minute)
}

func refused(status int, code, message string) *web.Response {
	return web.JSONStatus(status, js.NewObject("error", message, "code", code))
}

func Routes(r *web.Router) {
	r.Handle("/api/foods/enrichment", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			status, err := GetStatus(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(status), nil
		}),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := limitRuns(userID); err != nil {
				return nil, err
			}
			status, queued, err := startJob(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			if queued {
				wake(e.Ctx(), userID)
			}
			return web.JSONStatus(202, status), nil
		}),
		DELETE: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := limitRuns(userID); err != nil {
				return nil, err
			}
			status, err := cancelJob(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			abort(userID)
			return web.JSON(status), nil
		}),
	})

	r.Handle("/api/foods/[id]/enrich", web.Methods{POST: api.WithResource(enrichRoute)})
}

func enrichRoute(e *web.Event, r api.Resource) (*web.Response, error) {
	food, err := foods.Get(e.Ctx(), r.UserID, r.ID)
	if err != nil {
		return nil, err
	}
	if food == nil {
		return refused(404, "food_not_found", "Food not found"), nil
	}
	if food.Barcode == nil || js.Trim(*food.Barcode) == "" {
		return refused(400, "no_barcode", "Food has no barcode"), nil
	}
	if err := api.RateLimit("off:"+r.UserID, 30, api.Minute); err != nil {
		return nil, err
	}
	result, err := EnrichFood(e.Ctx(), r.UserID, r.ID, *food.Barcode)
	if err != nil {
		return nil, err
	}
	switch result.Status {
	case "gone":
		return refused(404, "food_not_found", "Food not found"), nil
	case "skipped":
		return refused(409, "food_changed", "Food changed during the lookup"), nil
	case "invalid":
		return refused(502, "off_invalid_response", "Open Food Facts returned a product that could not be read"), nil
	case "unavailable":
		report.Breadcrumb(e.Ctx(), "food-enrichment", "Open Food Facts unavailable", true, map[string]any{
			"httpStatus": result.Lookup.HTTPStatus, "retryAfterSeconds": result.Lookup.RetryAfterSeconds})
		response := refused(503, "off_unavailable", "Open Food Facts is unavailable")
		if after := result.Lookup.RetryAfterSeconds; after != nil && *after != 0 {
			response.Set("Retry-After", strconv.Itoa(*after))
		}
		return response, nil
	}
	return web.JSON(js.NewObject("food", result.Food, "outcome", result.Status)), nil
}
