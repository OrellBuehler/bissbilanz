package foods

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

type FavoriteFood struct {
	Food
	LogCount int    `json:"logCount" db:"logCount"`
	Type     string `json:"type"`
}

// ListFavoriteFoods is listFavoriteFoods, the most logged first.
func ListFavoriteFoods(ctx context.Context, userID string, limit float64) ([]FavoriteFood, error) {
	rows, err := db.All[FavoriteFood](ctx, app.DB(), db.F(`
		select ?, count(food_entries.id) as "logCount" from foods
		left join food_entries on (foods.id = food_entries.food_id and food_entries.user_id = ?)
		where (foods.user_id = ? and foods.is_favorite = ?)
		group by foods.id order by count(food_entries.id) DESC limit ?`, Columns(), userID, userID, true, limit))
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].Type = "food"
	}
	return nutrition.Round(rows), nil
}

type FavoriteRecipe struct {
	ID            string   `json:"id" db:"id"`
	Name          string   `json:"name" db:"name"`
	ImageURL      *string  `json:"imageUrl" db:"image_url"`
	CookedWeight  *float64 `json:"cookedWeight" db:"cooked_weight"`
	TotalServings float64  `json:"totalServings" db:"total_servings"`
	Macros
	IsFavorite bool    `json:"isFavorite"`
	Rating     *int    `json:"rating" db:"rating"`
	RatingNote *string `json:"ratingNote" db:"rating_note"`
	Type       string  `json:"type"`
	LogCount   int     `json:"logCount" db:"logCount"`
}

// ListFavoriteRecipes is listFavoriteRecipes, the most logged first.
func ListFavoriteRecipes(ctx context.Context, userID string, limit float64) ([]FavoriteRecipe, error) {
	rows, err := db.All[FavoriteRecipe](ctx, app.DB(), db.F(`
		select recipes.id, recipes.name, recipes.image_url, recipes.cooked_weight, recipes.total_servings,
			recipes.rating, recipes.rating_note, COALESCE(log_counts.log_count, 0) as "logCount", ?
		from recipes
		left join recipe_ingredients on recipes.id = recipe_ingredients.recipe_id
		left join foods on recipe_ingredients.food_id = foods.id
		left join (
			select recipe_id, count(food_entries.id) as log_count from food_entries
			where food_entries.user_id = ? group by food_entries.recipe_id
		) log_counts on recipes.id = log_counts.recipe_id
		where (recipes.user_id = ? and recipes.is_favorite = ?)
		group by recipes.id, log_counts.log_count
		order by COALESCE(log_counts.log_count, 0) DESC limit ?`, RecipeMacros(), userID, userID, true, limit))
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].IsFavorite, rows[i].Type = true, "recipe"
	}
	return nutrition.Round(rows), nil
}
