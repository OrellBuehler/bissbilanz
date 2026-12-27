// Package adopt is $lib/server/swiss-foods/adopt.ts and match.ts: copying a
// Swiss food into the user's foods, and telling which record a food is.
package adopt

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
)

const matchFoodFK = "swiss_food_matches_food_id_foods_id_fk"

// RecordMatch is recordSwissMatch: the food was compared with the Swiss
// database, and swissFoodID is what it took values from. False when the food
// was deleted in the meantime.
func RecordMatch(ctx context.Context, foodID string, swissFoodID *int) (bool, error) {
	row := js.NewObject("foodId", foodID, "swissFoodId", swissFoodID)
	_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.SwissFoodMatches, row).Append(
		db.F(`on conflict ("food_id") do update set ?`,
			db.UpdateSet(db.SwissFoodMatches, js.NewObject("swissFoodId", swissFoodID, "checkedAt", db.Raw("now()"))))))
	if err != nil && db.ConstraintName(err) == matchFoodFK {
		return false, nil
	}
	return err == nil, err
}

// SwissFood is adoptSwissFood: the record as one of the user's foods, per 100 g
// with the source as its brand. created is false for the copy already there.
func SwissFood(ctx context.Context, userID string, record *db.SwissFoodsRow) (food *foods.Food, created bool, err error) {
	// Through JSON, so that its whole numbers are numbers to the schema too.
	parsed, err := js.Parse(js.Stringify(swissfoods.Product(record)))
	if err != nil {
		return nil, false, err
	}
	product, _ := parsed.(*js.Object)
	existing, err := db.One[foods.Food](ctx, app.DB(), db.F(
		"select ? from foods where foods.user_id = ? and foods.kind = ? and foods.name = ? and foods.brand = ? limit ?",
		foods.Columns(), userID, "food", product.Get("name"), product.Get("brand"), 1))
	if err != nil {
		return nil, false, err
	}
	if existing != nil {
		rounded := nutrition.Round(*existing)
		return &rounded, false, nil
	}
	payload := js.NewObject()
	for _, key := range []string{"name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber"} {
		payload.Set(key, product.Get(key))
	}
	food, err = foods.Create(ctx, userID, payload.Assign(nutrients.PickNonNull(product)), nil, nil)
	if err != nil {
		return nil, false, err
	}
	swissFoodID := record.FoodID
	if _, err := RecordMatch(ctx, food.ID, &swissFoodID); err != nil {
		return nil, false, err
	}
	return food, true, nil
}
