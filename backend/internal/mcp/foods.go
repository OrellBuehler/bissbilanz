package mcp

import (
	"context"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
)

func init() {
	Register(
		Tool{"search_foods", searchFoods},
		Tool{"create_food", createFood},
		Tool{"get_food", getFood},
		Tool{"find_food_by_barcode", findFoodByBarcode},
		Tool{"update_food", updateFood},
		Tool{"delete_food", deleteFood},
		Tool{"list_recent_foods", listRecentFoods},
		Tool{"merge_foods", mergeFoods},
		Tool{"find_duplicate_foods", findDuplicateFoods},
		Tool{"list_favorites", listFavorites},
		Tool{"get_food_usage", getFoodUsage},
		Tool{"list_food_brands", listFoodBrands},
	)
}

const (
	searchFoodsLimit  = 50
	searchRecentFoods = 100
	recentFoodsLimit  = 25
	favoritesLimit    = 50
	usageEntries      = 20
	usageItems        = 50
	foodBrandsLimit   = 100
)

// argNumber is `args.key ?? fallback`.
func argNumber(args *js.Object, key string, fallback float64) float64 {
	if n, ok := args.Get(key).(float64); ok {
		return n
	}
	return fallback
}

// firstN is list.slice(0, n) for an n of zero or more.
func firstN[T any](list []T, n float64) []T {
	return list[:int(min(float64(len(list)), n))]
}

func searchFoods(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	query, _ := a.Get("query").(string)
	limit := argNumber(a, "limit", searchFoodsLimit)
	list, err := foods.List(ctx, userID, foods.ListOptions{Query: query, Limit: &limit, Offset: argNumber(a, "offset", 0)})
	if err != nil {
		return nil, wrap("search foods", err)
	}
	recent, err := foods.ListRecent(ctx, userID, searchRecentFoods)
	if err != nil {
		return nil, wrap("search foods", err)
	}
	used := map[string]bool{}
	for _, f := range recent {
		used[f.ID] = true
	}
	annotated := make([]*js.Object, len(list.Items))
	for i, food := range list.Items {
		annotated[i] = plain(food).(*js.Object).Set("recentlyUsed", used[food.ID])
	}
	slices.SortStableFunc(annotated, func(x, y *js.Object) int {
		a, b := x.Get("recentlyUsed").(bool), y.Get("recentlyUsed").(bool)
		switch {
		case a == b:
			return 0
		case a:
			return -1
		}
		return 1
	})
	return js.NewObject("foods", annotated), nil
}

func createFood(ctx context.Context, userID string, args any) (any, error) {
	food, err := foods.Create(ctx, userID, args, nil, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("foodId", food.ID, "success", true, "food", food), nil
}

func getFood(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("foodId").(string)
	food, err := foods.Get(ctx, userID, id)
	if err != nil {
		return nil, wrap("get food", err)
	}
	if food == nil {
		return js.NewObject("error", "Food not found"), nil
	}
	return food, nil
}

func findFoodByBarcode(ctx context.Context, userID string, args any) (any, error) {
	barcode, _ := args.(*js.Object).Get("barcode").(string)
	food, err := foods.FindByBarcode(ctx, userID, barcode, nil)
	if err != nil {
		return nil, wrap("find food by barcode", err)
	}
	if food != nil {
		return js.NewObject("found", true, "source", "database").Assign(plain(food).(*js.Object)), nil
	}
	product, err := openfoodfacts.FetchProduct(ctx, barcode)
	if err != nil {
		return nil, wrap("find food by barcode", err)
	}
	if product == nil {
		return js.NewObject("found", false), nil
	}
	return js.NewObject("found", true, "source", "openfoodfacts").Assign(product.Object()).
		Set("hint", "This food was found in Open Food Facts. Use create_food to save it to your database."), nil
}

func updateFood(ctx context.Context, userID string, args any) (any, error) {
	rest := args.(*js.Object).Clone()
	id, _ := rest.Get("foodId").(string)
	rest.Delete("foodId")
	food, err := foods.Update(ctx, userID, id, rest, nil, foods.ServerWrite{})
	if err != nil {
		return resultError(ctx, err), nil
	}
	if food == nil {
		return js.NewObject("error", "Food not found"), nil
	}
	return js.NewObject("success", true, "foodId", id), nil
}

func deleteFood(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("foodId").(string)
	force, _ := a.Get("force").(bool)
	result, err := foods.Delete(ctx, userID, id, force)
	if err != nil {
		return nil, wrap("delete food", err)
	}
	switch {
	case result.Blocked && len(result.LastIngredientRecipes) > 0:
		return js.NewObject("blocked", true, "entryCount", result.EntryCount,
			"lastIngredientRecipes", result.LastIngredientRecipes,
			"hint", "The food is the only ingredient of these recipes; force cannot delete it. Add another ingredient to them or delete the recipes first"), nil
	case result.Blocked:
		return js.NewObject("blocked", true, "entryCount", result.EntryCount,
			"hint", "Use force=true to delete with all entries"), nil
	}
	return js.NewObject("success", true), nil
}

// listRecentFoods does not await the list in the original, so a failure is not
// wrapped.
func listRecentFoods(ctx context.Context, userID string, args any) (any, error) {
	return foods.ListRecent(ctx, userID, argNumber(args.(*js.Object), "limit", recentFoodsLimit))
}

func mergeFoods(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	input := foods.MergeInput{}
	input.KeeperID, _ = a.Get("keeperId").(string)
	sources, _ := a.Get("sourceIds").([]any)
	for _, source := range sources {
		id, _ := source.(string)
		input.SourceIDs = append(input.SourceIDs, id)
	}
	input.Overrides, _ = a.Get("overrides").(*js.Object)
	food, err := foods.Merge(ctx, userID, input)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "food", food), nil
}

func findDuplicateFoods(ctx context.Context, userID string, _ any) (any, error) {
	groups, err := foods.FindDuplicateGroups(ctx, userID)
	if err != nil {
		return nil, wrap("find duplicate foods", err)
	}
	if groups == nil {
		groups = []foods.DuplicateGroup{}
	}
	return js.NewObject("total", len(groups), "groups", groups), nil
}

func listFavorites(ctx context.Context, userID string, _ any) (any, error) {
	favoriteFoods, err := foods.ListFavoriteFoods(ctx, userID, favoritesLimit)
	if err != nil {
		return nil, wrap("list favorites", err)
	}
	recipes, err := foods.ListFavoriteRecipes(ctx, userID, favoritesLimit)
	if err != nil {
		return nil, wrap("list favorites", err)
	}
	return js.NewObject("foods", favoriteFoods, "recipes", recipes), nil
}

func getFoodUsage(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("foodId").(string)
	usage, err := foods.FoodUsage(ctx, userID, id)
	if err != nil {
		return nil, wrap("get food usage", err)
	}
	if usage == nil {
		return js.NewObject("error", "Food not found"), nil
	}
	return js.NewObject(
		"totalEntries", usage.TotalEntries,
		"entries", firstN(usage.Entries, argNumber(a, "limit", usageEntries)),
		"totalRecipes", len(usage.Recipes),
		"recipes", firstN(usage.Recipes, usageItems),
		"totalSupplements", len(usage.Supplements),
		"supplements", firstN(usage.Supplements, usageItems)), nil
}

func listFoodBrands(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	query, _ := a.Get("query").(string)
	query = js.ToLower(js.Trim(query))
	all, err := foods.ListBrands(ctx, userID)
	if err != nil {
		return nil, wrap("list food brands", err)
	}
	brands := []foods.BrandStat{}
	for _, brand := range all {
		if query == "" || strings.Contains(js.ToLower(brand.Brand), query) {
			brands = append(brands, brand)
		}
	}
	return js.NewObject("total", len(brands), "brands", firstN(brands, argNumber(a, "limit", foodBrandsLimit))), nil
}
