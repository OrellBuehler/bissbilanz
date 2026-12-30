package routes

import (
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type page struct {
	Limit  float64 `json:"limit"`
	Offset float64 `json:"offset"`
}

// paginate is schema.safeParse of the limit and offset parameters.
func paginate(e *web.Event, schema string) (page, error) {
	query := e.Query()
	input := js.NewObject()
	for _, key := range []string{"limit", "offset"} {
		if v, ok := query.Get(key); ok {
			input.Set(key, v)
		} else {
			input.Set(key, nil)
		}
	}
	return api.Check[page](schema, input)
}

// minLabels reads the filter a labeller finds its work with: `minLabels=n`, or
// the older `unlabeled=true` for 1.
func minLabels(e *web.Event) (*float64, error) {
	query := e.Query()
	if value, ok := query.Get("minLabels"); ok {
		n, err := api.Check[float64]("minLabelsSchema", value)
		if err != nil {
			return nil, err
		}
		return &n, nil
	}
	if query.Value("unlabeled") == "true" {
		one := 1.0
		return &one, nil
	}
	return nil, nil
}

func listFoods(e *web.Event, userID string) (*web.Response, error) {
	query := e.Query()
	if barcode := query.Value("barcode"); barcode != "" {
		if !barcodePattern.MatchString(barcode) {
			return web.JSONStatus(400, api.ErrorBody("Invalid barcode format")), nil
		}
		food, err := foods.FindByBarcode(e.Ctx(), userID, barcode, nil)
		if err != nil {
			return nil, err
		}
		found := []foods.Food{}
		if food != nil {
			found = append(found, *food)
		}
		return web.JSON(js.NewObject("foods", found, "total", len(found))), nil
	}
	pagination, err := paginate(e, "foodsPaginationSchema")
	if err != nil {
		return nil, err
	}
	options := foods.ListOptions{Query: query.Value("q"), Offset: pagination.Offset}
	if options.MinLabels, err = minLabels(e); err != nil {
		return nil, err
	}
	delta := js.NewObject()
	for _, key := range []string{"after", "modifiedSince"} {
		if v := query.Value(key); v != "" {
			delta.Set(key, v)
		}
	}
	parsed, invalid := zod.ParseInto[struct {
		After         string `json:"after"`
		ModifiedSince string `json:"modifiedSince"`
	}]("foodDeltaQuerySchema", delta)
	if invalid != nil {
		return nil, invalid
	}
	options.ModifiedSince = parsed.ModifiedSince
	if parsed.After != "" {
		cursor, ok := foods.DecodeCursor(parsed.After)
		if !ok {
			return web.JSONStatus(400, api.ErrorBody("Invalid cursor")), nil
		}
		options.After = &cursor
	}
	if options.After != nil || options.ModifiedSince != "" || query.Has("limit") {
		options.Limit = &pagination.Limit
	}
	if options.After == nil && options.ModifiedSince == "" {
		body, err := foods.ListJSON(e.Ctx(), userID, options)
		if err != nil {
			return nil, err
		}
		return web.RawJSON(200, body), nil
	}
	list, err := foods.List(e.Ctx(), userID, options)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("foods", list.Items, "total", list.Total, "nextCursor", list.NextCursor)), nil
}

// deleted answers a delete that may have been blocked.
func deleted(result foods.DeleteResult) *web.Response {
	if !result.Blocked {
		return web.NoContent()
	}
	body := js.NewObject("error", "has_entries", "entryCount", result.EntryCount)
	if result.IngredientCount != nil {
		body.Set("ingredientCount", *result.IngredientCount).Set("recipeCount", *result.RecipeCount)
	}
	if result.SupplementIngredientCount != nil {
		body.Set("supplementIngredientCount", *result.SupplementIngredientCount)
	}
	if result.LastIngredientRecipes != nil {
		body.Set("lastIngredientRecipes", result.LastIngredientRecipes)
	}
	return web.JSONStatus(409, body)
}

// stale reports a delete queued offline that a newer edit beats.
func stale(e *web.Event, table *db.Table, id, userID string, editedAt *time.Time) (bool, error) {
	return lww.IsStaleDelete(e.Ctx(), table, id, userID, editedAt)
}

type labelsInput struct {
	Labels     []string `json:"labels"`
	Source     *string  `json:"source"`
	Confidence *float64 `json:"confidence"`
	Mode       *string  `json:"mode"`
}

func orDefault(p *string, fallback string) string {
	if p == nil {
		return fallback
	}
	return *p
}

// labelRoutes are GET and PUT of a food's or a recipe's labels.
func labelRoutes(subject foods.LabelSubject, schema, resource string) web.Methods {
	return web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			rows, err := foods.SubjectLabels(e.Ctx(), subject, r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("labels", rows)), nil
		}),
		PUT: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			input, err := api.Parse[labelsInput](e, schema)
			if err != nil {
				return nil, err
			}
			result, err := foods.SetLabels(e.Ctx(), subject, r.UserID, r.ID, input.Labels, orDefault(input.Source, "user"),
				foods.LabelOptions{Confidence: input.Confidence, Mode: orDefault(input.Mode, ""), ClientEditedAt: r.EditedAt})
			if err != nil {
				return nil, err
			}
			switch result.Status {
			case foods.LabelsNotFound:
				return api.NotFound(resource), nil
			case foods.LabelsConflict:
				return lww.Conflict(), nil
			}
			return web.JSON(result.LabelOutcome), nil
		}),
	}
}

// labelBatch is the POST of /api/foods/labels and /api/recipes/labels.
func labelBatch(subject foods.LabelSubject, schema string) web.Handler {
	return api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
		input, err := api.Parse[struct {
			Source     *string  `json:"source"`
			Confidence *float64 `json:"confidence"`
			Mode       *string  `json:"mode"`
			Items      []struct {
				FoodID   string   `json:"foodId"`
				RecipeID string   `json:"recipeId"`
				Labels   []string `json:"labels"`
			} `json:"items"`
		}](e, schema)
		if err != nil {
			return nil, err
		}
		items := make([]foods.LabelItem, len(input.Items))
		for i, item := range input.Items {
			items[i] = foods.LabelItem{ID: item.FoodID + item.RecipeID, Labels: item.Labels}
		}
		results, err := foods.SetLabelsBatch(e.Ctx(), subject, userID, items, orDefault(input.Source, "user"),
			foods.LabelOptions{Confidence: input.Confidence, Mode: orDefault(input.Mode, "")})
		if err != nil {
			return nil, err
		}
		out := make([]*js.Object, len(results))
		for i, result := range results {
			out[i] = result.Object(subject)
		}
		return web.JSON(js.NewObject("results", out)), nil
	})
}

func foodRoutes(r *web.Router) {
	r.Handle("/api/foods", web.Methods{
		GET: api.Authed(listFoods),
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			food, err := foods.Create(e.Ctx(), userID, body, nil, api.EditedAt(e))
			if err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("food", food)), nil
		}),
	})

	r.Handle("/api/foods/[id]", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			food, err := foods.Get(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if food == nil {
				return api.NotFound("Food"), nil
			}
			return web.JSON(js.NewObject("food", food)), nil
		}),
		PATCH: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			body, err := api.Body(e)
			if err != nil {
				return nil, err
			}
			food, err := foods.Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt, foods.ServerWrite{})
			if err != nil {
				return nil, err
			}
			return lww.Respond("food", food, r.EditedAt, "Food"), nil
		}),
		DELETE: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			lost, err := stale(e, db.Foods, r.ID, r.UserID, r.EditedAt)
			if err != nil {
				return nil, err
			}
			if lost {
				return lww.Conflict(), nil
			}
			result, err := foods.Delete(e.Ctx(), r.UserID, r.ID, e.Query().Value("force") == "true")
			if err != nil {
				return nil, err
			}
			return deleted(result), nil
		}),
	})

	r.Handle("/api/foods/[id]/labels", labelRoutes(foods.FoodSubject, "foodLabelsSetSchema", "Food"))

	r.Handle("/api/foods/[id]/usage", web.Methods{
		GET: api.WithResource(func(e *web.Event, r api.Resource) (*web.Response, error) {
			usage, err := foods.FoodUsage(e.Ctx(), r.UserID, r.ID)
			if err != nil {
				return nil, err
			}
			if usage == nil {
				return api.NotFound("Food"), nil
			}
			return web.JSON(usage), nil
		}),
	})

	r.Handle("/api/foods/batch", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			input, err := api.Parse[foods.BatchInput](e, "foodBatchSchema")
			if err != nil {
				return nil, err
			}
			results, err := foods.BatchAction(e.Ctx(), userID, input)
			if err != nil {
				return nil, err
			}
			succeeded := 0
			for _, result := range results {
				if result.Get("ok") == true {
					succeeded++
				}
			}
			return web.JSON(js.NewObject("results", results, "succeeded", succeeded, "failed", len(results)-succeeded)), nil
		}),
	})

	r.Handle("/api/foods/brands", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			brands, err := foods.ListBrands(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("brands", brands)), nil
		}),
	})

	r.Handle("/api/foods/ids", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			ids, err := foods.ListIDs(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("ids", ids)), nil
		}),
	})

	r.Handle("/api/foods/labels", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			kind, ok := e.Query().Get("kind")
			if ok && kind != "food" && kind != "supplement" {
				return web.JSONStatus(400, api.ErrorBody("kind must be food or supplement")), nil
			}
			stats, err := foods.ListLabelStats(e.Ctx(), userID, kind)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("labels", stats)), nil
		}),
		POST: labelBatch(foods.FoodSubject, "foodLabelsBatchSchema"),
	})

	r.Handle("/api/foods/recent", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			recent, err := foods.ListRecent(e.Ctx(), userID, 25)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("foods", recent)), nil
		}),
	})
}
