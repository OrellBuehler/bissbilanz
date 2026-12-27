package foods

import (
	"context"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// UsageEntryLimit cuts the list of entries; the total tells clients.
const UsageEntryLimit = 200

type UsageEntry struct {
	ID       string    `json:"id" db:"id"`
	Date     string    `json:"date" db:"date"`
	MealType string    `json:"mealType" db:"meal_type"`
	Servings float64   `json:"servings" db:"servings"`
	EatenAt  time.Time `json:"eatenAt" db:"eaten_at"`
}

type EntryUsage struct {
	TotalEntries int          `json:"totalEntries"`
	Entries      []UsageEntry `json:"entries"`
}

func entryUsage(ctx context.Context, where db.Frag) (EntryUsage, error) {
	total, err := countRows(ctx, app.DB(), db.F("select count(*) from food_entries where ?", where))
	if err != nil {
		return EntryUsage{}, err
	}
	entries, err := db.All[UsageEntry](ctx, app.DB(), db.F(`
		select id, date, meal_type, servings, eaten_at from food_entries where ?
		order by date desc, eaten_at desc, created_at desc limit ?`, where, UsageEntryLimit))
	return EntryUsage{TotalEntries: total, Entries: entries}, err
}

// RecipeUsage is getRecipeUsage, nil for a recipe the user does not have.
func RecipeUsage(ctx context.Context, userID, recipeID string) (*EntryUsage, error) {
	found, err := db.One[string](ctx, app.DB(), db.F("select id from recipes where id = ? and user_id = ?", recipeID, userID))
	if err != nil || found == nil {
		return nil, err
	}
	usage, err := entryUsage(ctx, db.F("(recipe_id = ? and user_id = ?)", recipeID, userID))
	return &usage, err
}

type usedByRecipe struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	IsLastIngredient bool   `json:"isLastIngredient"`
}

type FoodUsageResult struct {
	EntryUsage
	Recipes     []usedByRecipe `json:"recipes"`
	Supplements []Ref          `json:"supplements"`
}

// FoodUsage is getFoodUsage, nil for a food the user does not have.
func FoodUsage(ctx context.Context, userID, foodID string) (*FoodUsageResult, error) {
	found, err := db.One[string](ctx, app.DB(), db.F("select id from foods where id = ? and user_id = ?", foodID, userID))
	if err != nil || found == nil {
		return nil, err
	}
	usage, err := entryUsage(ctx, db.F("(food_id = ? and user_id = ?)", foodID, userID))
	if err != nil {
		return nil, err
	}
	recipes, err := db.All[Ref](ctx, app.DB(), db.F(`
		select distinct recipes.id, recipes.name from recipe_ingredients
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		where recipe_ingredients.food_id = ? and recipes.user_id = ?
		order by recipes.name`, foodID, userID))
	if err != nil {
		return nil, err
	}
	last, err := FindLastIngredientRecipes(ctx, app.DB(), userID, foodID)
	if err != nil {
		return nil, err
	}
	supplements, err := db.All[Ref](ctx, app.DB(), db.F(`
		select distinct supplements.id, supplements.name from supplement_ingredients
		inner join supplements on supplements.id = supplement_ingredients.supplement_id
		where supplement_ingredients.food_id = ? and supplements.user_id = ?
		order by supplements.name`, foodID, userID))
	if err != nil {
		return nil, err
	}
	out := &FoodUsageResult{EntryUsage: usage, Recipes: make([]usedByRecipe, len(recipes)), Supplements: supplements}
	for i, r := range recipes {
		out.Recipes[i] = usedByRecipe{r.ID, r.Name, slices.ContainsFunc(last, func(l Ref) bool { return l.ID == r.ID })}
	}
	return out, nil
}
