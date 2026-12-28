package foodpackage

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type selectionRequest struct {
	All            bool     `json:"all"`
	FoodIDs        []string `json:"foodIds"`
	RecipeIDs      []string `json:"recipeIds"`
	Brands         []string `json:"brands"`
	Labels         []string `json:"labels"`
	IncludeRecipes string   `json:"includeRecipes"`
}

func parseSelection(body any) (*selectionRequest, error) {
	parsed, invalid := zod.ParseInto[*js.Object]("foodPackageSelectionSchema", body)
	if invalid != nil {
		return nil, invalid
	}
	out := &selectionRequest{}
	return out, zod.Decode(parsed, out)
}

type selectedFood struct {
	foods.Food
	role string
}

type selection struct {
	foods       []selectedFood
	recipes     []db.RecipesRow
	ingredients []db.RecipeIngredientsRow
	steps       []db.RecipeStepsRow
}

func tooMany(limit int, what string) error {
	return api.Fail(413, "A package can hold at most "+js.NumberString(float64(limit))+" "+what)
}

// resolveSelection turns an export request into the rows of the package. Only
// regular foods of the user count; a recipe always brings its ingredient foods.
func resolveSelection(ctx context.Context, userID string, request *selectionRequest) (*selection, error) {
	includeRecipes := request.IncludeRecipes
	if includeRecipes == "" {
		includeRecipes = "none"
		if request.All {
			includeRecipes = "all"
		}
	}

	ownFood := db.F("foods.user_id = ? and foods.kind = ?", userID, "food")
	var foodFilter db.Frag
	if request.All {
		foodFilter = ownFood
	} else {
		var any []db.Frag
		if len(request.FoodIDs) > 0 {
			any = append(any, db.In(db.Raw("foods.id"), request.FoodIDs))
		}
		var brands []string
		for _, brand := range request.Brands {
			brands = append(brands, js.ToLower(js.Trim(brand)))
		}
		if brands = unique(brands); len(brands) > 0 {
			any = append(any, db.In(db.Raw("lower(btrim(foods.brand))"), brands))
		}
		if list := labels.NormalizeAll(request.Labels); len(list) > 0 {
			any = append(any, db.F("foods.id in (select food_id from food_labels where user_id = ? and ?)",
				userID, db.In(db.Raw("food_labels.label"), list)))
		}
		if len(any) > 0 {
			foodFilter = db.And(ownFood, db.Or(any...))
		}
	}

	var selected []foods.Food
	var err error
	if !foodFilter.Empty() {
		if selected, err = db.All[foods.Food](ctx, app.DB(), db.F("select ? from foods where ? order by foods.name, foods.id limit ?",
			foods.Columns(), foodFilter, maxFoods+1)); err != nil {
			return nil, err
		}
	}
	if len(selected) > maxFoods {
		return nil, tooMany(maxFoods, "foods")
	}
	out := &selection{}
	selectedIDs := map[string]bool{}
	var ids []string
	for _, food := range selected {
		out.foods = append(out.foods, selectedFood{food, "selected"})
		selectedIDs[food.ID] = true
		ids = append(ids, food.ID)
	}

	var filters []db.Frag
	if includeRecipes == "all" {
		filters = append(filters, db.Raw("true"))
	}
	if len(request.RecipeIDs) > 0 {
		filters = append(filters, db.In(db.Raw("recipes.id"), request.RecipeIDs))
	}
	if includeRecipes == "related" && len(ids) > 0 {
		related, err := collect(ids, func(part []string) ([]string, error) {
			return db.All[string](ctx, app.DB(), db.F("select distinct recipe_id from recipe_ingredients where ?",
				db.In(db.Raw("recipe_ingredients.food_id"), part)))
		})
		if err != nil {
			return nil, err
		}
		if len(related) > 0 {
			filters = append(filters, db.In(db.Raw("recipes.id"), related))
		}
	}
	if len(filters) > 0 {
		if out.recipes, err = db.All[db.RecipesRow](ctx, app.DB(), db.F(
			"select ? from recipes where recipes.user_id = ? and ? order by recipes.name, recipes.id limit ?",
			db.Recipes.Columns("recipes"), userID, db.Or(filters...), maxRecipes+1)); err != nil {
			return nil, err
		}
	}
	if len(out.recipes) > maxRecipes {
		return nil, tooMany(maxRecipes, "recipes")
	}

	var recipeIDs []string
	for _, recipe := range out.recipes {
		recipeIDs = append(recipeIDs, recipe.ID)
	}
	if out.ingredients, err = collect(recipeIDs, func(part []string) ([]db.RecipeIngredientsRow, error) {
		return db.All[db.RecipeIngredientsRow](ctx, app.DB(), db.F(
			"select ? from recipe_ingredients where ? order by recipe_ingredients.recipe_id, recipe_ingredients.sort_order",
			db.RecipeIngredients.Columns("recipe_ingredients"), db.In(db.Raw("recipe_ingredients.recipe_id"), part)))
	}); err != nil {
		return nil, err
	}
	if out.steps, err = collect(recipeIDs, func(part []string) ([]db.RecipeStepsRow, error) {
		return db.All[db.RecipeStepsRow](ctx, app.DB(), db.F(
			"select ? from recipe_steps where ? order by recipe_steps.recipe_id, recipe_steps.sort_order",
			db.RecipeSteps.Columns("recipe_steps"), db.In(db.Raw("recipe_steps.recipe_id"), part)))
	}); err != nil {
		return nil, err
	}

	var missing []string
	for _, row := range out.ingredients {
		if !selectedIDs[row.FoodID] {
			missing = append(missing, row.FoodID)
		}
	}
	closure, err := collect(unique(missing), func(part []string) ([]foods.Food, error) {
		return db.All[foods.Food](ctx, app.DB(), db.F("select ? from foods where foods.user_id = ? and ?",
			foods.Columns(), userID, db.In(db.Raw("foods.id"), part)))
	})
	if err != nil {
		return nil, err
	}
	for _, food := range closure {
		out.foods = append(out.foods, selectedFood{food, "ingredient"})
	}
	if len(out.foods) > maxFoods {
		return nil, tooMany(maxFoods, "foods")
	}
	return out, nil
}
