package swissfoods

import (
	"context"
	"math"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// A search box cannot wait longer; whatever is still loading then is left out
// and cached for the next search.
const searchBudget = 7000 * time.Millisecond

const retryAfterSeconds = "60"

func userLang(e *web.Event) string {
	if user := e.Locals.User; user != nil && user.Locale != nil {
		return Lang(*user.Locale)
	}
	return Lang("")
}

// Request gives the food id and language of a /api/swiss-foods/{id} request.
func Request(e *web.Event) (float64, string, error) {
	params := js.NewObject()
	for name, value := range e.Params {
		params.Set(name, value)
	}
	id, err := api.Check[struct {
		ID string `json:"id"`
	}]("swissFoodIdParamsSchema", params)
	if err != nil {
		return 0, "", err
	}
	query, err := api.Check[struct {
		Lang *string `json:"lang"`
	}]("swissFoodLangQuerySchema", e.Query().Object())
	if err != nil {
		return 0, "", err
	}
	lang := userLang(e)
	if query.Lang != nil {
		lang = *query.Lang
	}
	return js.ParseNumber(id.ID), lang, nil
}

// UnavailableResponse answers when the database could not and nothing was
// cached: an expected outage, not a bug. err is a DatabaseError.
func UnavailableResponse(ctx context.Context, err *DatabaseError) *web.Response {
	report.Breadcrumb(ctx, "swiss-foods", "Swiss Food Composition Database lookup failed", true,
		map[string]any{"reason": err.Reason})
	status, code := 503, "swiss_unavailable"
	if err.Reason == "rate_limited" {
		status, code = 429, "rate_limited"
	}
	return web.JSONStatus(status, js.NewObject("error", err.Error(), "code", code)).
		Set("Retry-After", retryAfterSeconds)
}

func Routes(r *web.Router) {
	r.Handle("/api/swiss-foods/search", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := api.RateLimit("swiss-search:"+userID, 30, api.Minute); err != nil {
				return nil, err
			}
			query, err := api.Check[struct {
				Q     string   `json:"q"`
				Lang  *string  `json:"lang"`
				Limit *float64 `json:"limit"`
			}]("swissFoodSearchQuerySchema", e.Query().Object())
			if err != nil {
				return nil, err
			}
			options := Options{UserID: userID, Budget: searchBudget}
			if query.Limit != nil {
				options.Limit = int(math.Trunc(*query.Limit))
			}
			lang := userLang(e)
			if query.Lang != nil {
				lang = *query.Lang
			}
			result, err := Search(e.Ctx(), query.Q, lang, options)
			if err != nil {
				return nil, err
			}
			results := make([]*js.Object, len(result.Foods))
			for i, food := range result.Foods {
				results[i] = Product(food)
			}
			return web.JSON(js.NewObject("results", results, "unavailable", result.Unavailable)), nil
		}),
	})

	r.Handle("/api/swiss-foods/[id]", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := api.RateLimit("swiss:"+userID, 30, api.Minute); err != nil {
				return nil, err
			}
			foodID, lang, err := Request(e)
			if err != nil {
				return nil, err
			}
			food, err := Get(e.Ctx(), foodID, lang, userID)
			if failure, ok := err.(*DatabaseError); ok {
				return UnavailableResponse(e.Ctx(), failure), nil
			}
			if err != nil {
				return nil, err
			}
			if food == nil {
				return web.JSONStatus(404, api.ErrorBody("Food not found")), nil
			}
			return web.JSON(js.NewObject("product", Product(food))), nil
		}),
	})
}
