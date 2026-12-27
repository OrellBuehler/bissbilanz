package routes

import (
	"context"
	"errors"
	"math"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/catalog"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods/adopt"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const (
	imagePartPrefix = "image."
	// The foods JSON (up to ~15 KB a food) plus one capped image per food.
	maxBulkBodyBytes = foods.MaxBulkCreateFoods * (foods.MaxBulkImageBytes + 16*1024)
)

func toolRoutes(r *web.Router) {
	r.Handle("/api/foods/merge", web.Methods{POST: api.Authed(mergeFoods)})
	r.Handle("/api/foods/duplicates", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			groups, err := foods.FindDuplicateGroups(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("groups", groups)), nil
		}),
	})
	r.Handle("/api/foods/bulk", web.Methods{POST: api.Authed(bulkFoods)})

	r.Handle("/api/catalog/search", web.Methods{GET: api.Authed(searchCatalog)})
	r.Handle("/api/catalog/barcode/[code]", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			code := e.Params["code"]
			if !nutrition.IsValidBarcode(code) {
				return web.JSONStatus(400, api.ErrorBody("Invalid barcode format")), nil
			}
			result, err := catalog.ByBarcode(e.Ctx(), userID, code)
			if err != nil {
				return nil, err
			}
			if result == nil {
				return web.JSONStatus(404, js.NewObject("found", false)), nil
			}
			return web.JSON(js.NewObject("found", true, "result", result)), nil
		}),
	})
	r.Handle("/api/catalog/[id]/save", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			id, err := api.UUID(e.Params["id"])
			if err != nil {
				return nil, err
			}
			food, err := catalog.Instantiate(e.Ctx(), userID, id)
			if err != nil {
				return nil, err
			}
			if food == nil {
				return web.JSONStatus(404, api.ErrorBody("Catalog food not found or not accessible")), nil
			}
			return web.JSONStatus(201, js.NewObject("food", food)), nil
		}),
	})

	r.Handle("/api/openfoodfacts/[barcode]/save", web.Methods{POST: api.Authed(saveProduct)})
	r.Handle("/api/swiss-foods/[id]/save", web.Methods{POST: api.Authed(saveSwissFood)})
}

func mergeFoods(e *web.Event, userID string) (*web.Response, error) {
	data, err := api.Parse[*js.Object](e, "foodMergeSchema")
	if err != nil {
		return nil, err
	}
	input := foods.MergeInput{}
	input.KeeperID, _ = data.Get("keeperId").(string)
	sources, _ := data.Get("sourceIds").([]any)
	for _, source := range sources {
		id, _ := source.(string)
		input.SourceIDs = append(input.SourceIDs, id)
	}
	input.Overrides, _ = data.Get("overrides").(*js.Object)
	food, err := foods.Merge(e.Ctx(), userID, input)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("food", food)), nil
}

// foodsPart reads the JSON list of a bulk create.
func foodsPart(part *web.Field) ([]any, error) {
	if part == nil {
		return nil, api.Fail(400, "Missing foods part")
	}
	text := part.Text
	if part.File != nil {
		text = js.DecodeText(part.File.Bytes)
	}
	parsed, err := js.Parse([]byte(text))
	list, ok := parsed.([]any)
	if err != nil || !ok {
		return nil, api.Fail(400, "foods must be a JSON array")
	}
	return list, nil
}

func bulkFoods(e *web.Event, userID string) (*web.Response, error) {
	form, err := images.ReadCappedForm(e, maxBulkBodyBytes, nil)
	if err != nil {
		return nil, err
	}
	items, err := foodsPart(form.Get("foods"))
	if err != nil {
		return nil, err
	}
	files := map[string]*web.File{}
	for _, field := range form {
		if strings.HasPrefix(field.Name, imagePartPrefix) && field.File != nil {
			files[js.ToLower(field.Name[len(imagePartPrefix):])] = field.File
		}
	}
	results, err := foods.BulkCreate(e.Ctx(), userID, items, files, api.EditedAt(e))
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("results", results)), nil
}

func searchCatalog(e *web.Event, userID string) (*web.Response, error) {
	q := e.Query().Value("q")
	raw, given := e.Query().Get("limit")
	if !given {
		raw = "20"
	}
	limit := js.ParseNumber(raw)
	if math.IsNaN(limit) || math.IsInf(limit, 0) {
		limit = 20
	} else {
		limit = min(max(limit, 1), 50)
	}
	results := []catalog.Result{}
	if js.Len(js.Trim(q)) >= 2 {
		var err error
		if results, err = catalog.Search(e.Ctx(), userID, q, limit); err != nil {
			return nil, err
		}
	}
	return web.JSON(js.NewObject("results", results)), nil
}

// asServerError keeps a schema refusal of a food the server built itself a 500.
func asServerError(err error) error {
	var invalid *zod.Error
	if errors.As(err, &invalid) {
		return errors.New(invalid.Error())
	}
	return err
}

func productPayload(ctx context.Context, userID string, product *openfoodfacts.Product) (*foods.Food, error) {
	payload, err := js.Parse(js.Stringify(product.Object()))
	if err != nil {
		return nil, err
	}
	food, err := foods.Create(ctx, userID, payload, nil, nil)
	return food, asServerError(err)
}

func saveProduct(e *web.Event, userID string) (*web.Response, error) {
	barcode := e.Params["barcode"]
	if !nutrition.IsValidBarcode(barcode) {
		return web.JSONStatus(400, api.ErrorBody("Invalid barcode format")), nil
	}
	// A food the user already has is answered instead of a barcode conflict.
	existing, err := foods.FindByBarcode(e.Ctx(), userID, barcode, nil)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return web.JSON(js.NewObject("food", nutrition.Round(*existing))), nil
	}
	if err := api.RateLimit("off:"+userID, 30, api.Minute); err != nil {
		return nil, err
	}
	product, err := openfoodfacts.FetchProduct(e.Ctx(), barcode)
	if err != nil {
		return nil, err
	}
	if product == nil {
		return web.JSONStatus(404, api.ErrorBody("Product not found")), nil
	}
	food, err := productPayload(e.Ctx(), userID, product)
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(201, js.NewObject("food", food)), nil
}

func saveSwissFood(e *web.Event, userID string) (*web.Response, error) {
	if err := api.RateLimit("swiss:"+userID, 30, api.Minute); err != nil {
		return nil, err
	}
	foodID, lang, err := swissfoods.Request(e)
	if err != nil {
		return nil, err
	}
	record, err := swissfoods.Get(e.Ctx(), foodID, lang, userID)
	if failure, ok := err.(*swissfoods.DatabaseError); ok {
		return swissfoods.UnavailableResponse(e.Ctx(), failure), nil
	}
	if err != nil {
		return nil, err
	}
	if record == nil {
		return web.JSONStatus(404, api.ErrorBody("Food not found")), nil
	}
	food, created, err := adopt.SwissFood(e.Ctx(), userID, record)
	if err != nil {
		return nil, asServerError(err)
	}
	status := 200
	if created {
		status = 201
	}
	return web.JSONStatus(status, js.NewObject("food", food)), nil
}
