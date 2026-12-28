package mcp

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
)

func init() {
	Register(
		Tool{"search_openfoodfacts", searchOpenFoodFacts},
		Tool{"search_nutrient_database", searchNutrientDatabase},
		Tool{"search_swiss_food_database", searchSwissFoodDatabase},
	)
}

const (
	offProducts     = 5
	swissProducts   = 5
	swissMaxAsked   = 10
	swissToolBudget = 10 * time.Second
)

func searchOpenFoodFacts(ctx context.Context, _ string, args any) (any, error) {
	a := args.(*js.Object)
	query, _ := a.Get("query").(string)
	found := openfoodfacts.Search(ctx, query, argNumber(a, "limit", offProducts))
	products := make([]any, len(found.Products))
	for i, p := range found.Products {
		products[i] = p.Object()
	}
	if found.Unavailable {
		return js.NewObject("products", products, "count", 0, "unavailable", true,
			"hint", "Open Food Facts did not answer. This is not an empty result: search again, or use find_food_by_barcode when a barcode is known."), nil
	}
	return js.NewObject("products", products, "count", len(products)), nil
}

func searchNutrientDatabase(ctx context.Context, userID string, args any) (any, error) {
	query, _ := args.(*js.Object).Get("query").(string)
	records, err := fooddata.SearchFoods(ctx, userID, query)
	if err != nil {
		// Not configured, limited, unreachable or an unreadable query: the model
		// should use another source.
		var refused *fooddata.DatabaseError
		if errors.As(err, &refused) {
			return js.NewObject("foods", []any{}, "unavailable", true, "hint", refused.Message), nil
		}
		return nil, wrap("search the nutrient database", err)
	}
	out := make([]any, len(records))
	for i, food := range records {
		out[i] = js.NewObject("fdcId", food.FDCID, "description", food.Description, "dataType", food.DataType,
			"per100g", food.Per100g, "nutrientsPer100g", food.Nutrients)
	}
	result := js.NewObject("foods", out)
	if len(out) == 0 {
		result.Set("note", "No records. Try a shorter English name, or use another source.")
	}
	return result, nil
}

func searchSwissFoodDatabase(ctx context.Context, userID string, args any) (any, error) {
	const op = "search the Swiss Food Composition Database"
	a := args.(*js.Object)
	query, _ := a.Get("query").(string)
	lang, ok := a.Get("language").(string)
	if !ok {
		locale, err := preferences.UserLocale(ctx, userID)
		if err != nil {
			return nil, wrap(op, err)
		}
		lang = swissfoods.Lang(locale)
	}
	found, err := swissfoods.Search(ctx, query, lang, swissfoods.Options{
		UserID: userID,
		Limit:  int(min(argNumber(a, "limit", swissProducts), swissMaxAsked)),
		Budget: swissToolBudget,
	})
	if err != nil {
		return nil, wrap(op, err)
	}
	// Nutrients the database has no value for are left out rather than sent as null.
	products := make([]any, len(found.Foods))
	for i, food := range found.Foods {
		product := plain(swissfoods.Product(food)).(*js.Object)
		for _, key := range slices.Clone(product.Keys()) {
			if product.Get(key) == nil {
				product.Delete(key)
			}
		}
		products[i] = product
	}
	result := js.NewObject("products", products, "count", len(products),
		"source", swissfoods.SourceNames[lang], "sourceUrl", swissfoods.SourceURL)
	if found.Unavailable {
		result.Set("unavailable", true).Set("hint",
			"The Swiss Food Composition Database did not answer in full, so products may be missing. This is not an empty result: search again later or use another source.")
	}
	return result, nil
}
