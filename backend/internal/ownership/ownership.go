// Package ownership guards references to foods and recipes: without it a
// client's id would be stored unchecked and the read-back would show another
// user's food.
package ownership

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

// AssertFood is assertFoodOwned.
func AssertFood(ctx context.Context, q db.Q, userID, foodID string) error {
	row, err := db.One[string](ctx, q, db.F("select id from foods where id = ? and user_id = ? limit 1", foodID, userID))
	if err == nil && row == nil {
		return api.Fail(404, "Food not found")
	}
	return err
}

// AssertFoodForIngredient also requires the ingredient's unit to be of the
// food's dimension.
func AssertFoodForIngredient(ctx context.Context, q db.Q, userID, foodID, servingUnit string) error {
	row, err := db.One[struct {
		ID          string `db:"id"`
		ServingUnit string `db:"serving_unit"`
	}](ctx, q, db.F("select id, serving_unit from foods where id = ? and user_id = ? limit 1", foodID, userID))
	switch {
	case err != nil:
		return err
	case row == nil:
		return api.Fail(404, "Food not found")
	case !nutrition.SameDimension(servingUnit, row.ServingUnit):
		return api.Fail(400, `incompatible_unit: ingredient unit "`+servingUnit+`" cannot be converted to food unit "`+row.ServingUnit+`"`)
	}
	return nil
}

// AssertRecipe is assertRecipeOwned.
func AssertRecipe(ctx context.Context, q db.Q, userID, recipeID string) error {
	row, err := db.One[string](ctx, q, db.F("select id from recipes where id = ? and user_id = ? limit 1", recipeID, userID))
	if err == nil && row == nil {
		return api.Fail(404, "Recipe not found")
	}
	return err
}
