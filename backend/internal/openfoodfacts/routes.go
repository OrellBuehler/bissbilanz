package openfoodfacts

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// found is a product with `id` mirroring the barcode, which the clients require.
func found(p *Product) *js.Object {
	return p.Object().Set("id", p.Barcode)
}

func Routes(r *web.Router) {
	r.Handle("/api/openfoodfacts/search", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := api.RateLimit("off-search:"+userID, 30, api.Minute); err != nil {
				return nil, err
			}
			q := e.Query().Value("q")
			if js.Len(js.Trim(q)) < 2 {
				return web.JSON(js.NewObject("results", []any{}, "unavailable", false)), nil
			}
			raw, given := e.Query().Get("limit")
			if !given {
				raw = "10"
			}
			limit := js.ParseNumber(raw)
			if math.IsNaN(limit) || math.IsInf(limit, 0) {
				limit = 10
			} else {
				limit = min(max(limit, 1), searchPageSize)
			}
			search := Search(e.Ctx(), q, limit)
			// Only products that can be instantiated by barcode, so every
			// result in the picker is pickable.
			results := []any{}
			for _, p := range search.Products {
				if nutrition.IsValidBarcode(p.Barcode) {
					results = append(results, found(p))
				}
			}
			return web.JSON(js.NewObject("results", results, "unavailable", search.Unavailable)), nil
		}),
	})

	r.Handle("/api/openfoodfacts/[barcode]", web.Methods{
		GET: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if err := api.RateLimit("off:"+userID, 30, api.Minute); err != nil {
				return nil, err
			}
			barcode := e.Params["barcode"]
			if !nutrition.IsValidBarcode(barcode) {
				return web.JSONStatus(400, api.ErrorBody("Invalid barcode format")), nil
			}
			product, err := FetchProduct(e.Ctx(), barcode)
			if err != nil {
				return nil, err
			}
			if product == nil {
				return web.JSONStatus(404, api.ErrorBody("Product not found")), nil
			}
			return web.JSON(js.NewObject("product", found(product))), nil
		}),
	})
}
