package foods

import (
	"context"
	"errors"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

// mergeableFields are MERGEABLE_FIELDS: what a merge may change on the keeper.
var mergeableFields = slices.Concat(
	[]string{"name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber"},
	nutrients.AllKeys,
	[]string{"barcode", "isFavorite", "rating", "ratingNote", "nutriScore", "novaGroup", "additives",
		"ingredientsText", "imageUrl"},
)

// isEmptyValue is isEmpty: a value another food's may fill in.
func isEmptyValue(v any) bool {
	switch x := v.(type) {
	case nil, js.Undefined:
		return true
	case string:
		return js.Trim(x) == ""
	case []any:
		return len(x) == 0
	}
	return false
}

// ComputeMergedFood is computeMergedFood: the mergeable fields of the keeper,
// its empty ones filled from the source. Both are foods as JSON values.
func ComputeMergedFood(keeper, source *js.Object) *js.Object {
	merged := js.NewObject()
	verdict := keeper
	if isEmptyValue(keeper.Get("rating")) && isEmptyValue(keeper.Get("ratingNote")) {
		verdict = source
	}
	for _, field := range mergeableFields {
		k, s := keeper.Get(field), source.Get(field)
		switch {
		case field == "isFavorite":
			merged.Set(field, truthy(k) || truthy(s))
		case field == "rating" || field == "ratingNote":
			merged.Set(field, orNil(verdict, field))
		case isEmptyValue(k) && !isEmptyValue(s):
			merged.Set(field, s)
		default:
			merged.Set(field, k)
		}
	}
	return merged
}

// truthy is Boolean(v) for what an isFavorite can hold.
func truthy(v any) bool {
	b, _ := v.(bool)
	return b
}

// ServingsRescaleFactor is servingsRescaleFactor: what a serving count of the
// source is multiplied with to mean the same amount of the keeper. A gram counts
// as a milliliter.
func ServingsRescaleFactor(sourceSize float64, sourceUnit string, keeperSize float64, keeperUnit string) float64 {
	if !(keeperSize > 0) {
		return 1
	}
	return nutrition.BaseUnits(sourceSize, sourceUnit) / nutrition.BaseUnits(keeperSize, keeperUnit)
}

// RescaleIngredient is rescaleIngredient.
func RescaleIngredient(quantity float64, unit string, sourceSize float64, sourceUnit string, keeperSize float64, keeperUnit string) (float64, string) {
	if nutrition.SameDimension(unit, keeperUnit) || !(sourceSize > 0) || !(keeperSize > 0) {
		return quantity, unit
	}
	inSourceUnit := nutrition.ConvertQuantity(quantity, unit, sourceUnit)
	return (inSourceUnit / sourceSize) * keeperSize, keeperUnit
}

// MergeInput is a parsed foodMergeSchema value.
type MergeInput struct {
	KeeperID  string
	SourceIDs []string
	Overrides *js.Object
}

func asObject(row db.FoodsRow) (*js.Object, error) {
	v, err := js.Parse(js.Stringify(row))
	if err != nil {
		return nil, err
	}
	o, _ := v.(*js.Object)
	return o, nil
}

// Merge is mergeFoods: MergeIn in a transaction of its own.
func Merge(ctx context.Context, userID string, input MergeInput) (*Food, error) {
	var updated *Food
	var orphaned []string
	err := app.DB().Tx(ctx, func(tx *db.Tx) (err error) {
		updated, orphaned, err = MergeIn(ctx, tx, userID, input)
		return err
	})
	if err != nil {
		return nil, err
	}
	images.UnlinkUploads(ctx, orphaned, userID)
	food := nutrition.Round(*updated)
	return &food, nil
}

// MergeIn is mergeFoodsIn: the sources' diary entries, plans, ingredients and labels
// move to the keeper, which takes over what it lacks, and the sources go. It also
// returns the pictures nothing refers to any more once the transaction is through.
func MergeIn(ctx context.Context, tx *db.Tx, userID string, input MergeInput) (*Food, []string, error) {
	keeperID := input.KeeperID
	if len(input.SourceIDs) == 0 {
		return nil, nil, api.Fail(400, "At least one source food is required")
	}
	if slices.Contains(input.SourceIDs, keeperID) {
		return nil, nil, api.Fail(400, "A food cannot be merged with itself")
	}
	unique := []string{}
	for _, id := range input.SourceIDs {
		if !slices.Contains(unique, id) {
			unique = append(unique, id)
		}
	}

	allIDs := append([]string{keeperID}, unique...)
	rows, err := db.All[db.FoodsRow](ctx, tx, db.F("select ? from foods where foods.user_id = ? and ?",
		db.Foods.Columns("foods"), userID, db.In(db.Raw("foods.id"), allIDs)))
	if err != nil {
		return nil, nil, err
	}
	if len(rows) != len(allIDs) {
		return nil, nil, api.Fail(404, "One or more foods not found")
	}
	// Ids are compared as sent, so one in capitals is missed here.
	row := func(id string) *db.FoodsRow {
		if at := slices.IndexFunc(rows, func(r db.FoodsRow) bool { return r.ID == id }); at >= 0 {
			return &rows[at]
		}
		return nil
	}
	keeper := row(keeperID)
	if keeper == nil {
		return nil, nil, api.Fail(404, "Keeper food not found")
	}
	sources := []*db.FoodsRow{}
	for _, id := range unique {
		if r := row(id); r != nil {
			sources = append(sources, r)
		}
	}
	if len(sources) == 0 {
		return nil, nil, errors.New("Cannot read properties of undefined (reading 'name')")
	}

	kept, err := asObject(*keeper)
	if err != nil {
		return nil, nil, err
	}
	merged := js.NewObject()
	for _, source := range sources {
		other, err := asObject(*source)
		if err != nil {
			return nil, nil, err
		}
		merged = ComputeMergedFood(kept.Clone().Assign(merged), other)
	}
	if input.Overrides != nil {
		input.Overrides.Each(func(key string, value any) {
			if slices.Contains(mergeableFields, key) {
				merged.Set(key, value)
			}
		})
	}

	for _, source := range sources {
		factor := ServingsRescaleFactor(source.ServingSize, source.ServingUnit, keeper.ServingSize, keeper.ServingUnit)
		if _, err := db.Exec(ctx, tx, db.F("update food_entries set ? where user_id = ? and food_id = ?",
			db.UpdateSet(db.FoodEntries, js.NewObject("foodId", keeperID,
				"servings", db.F("food_entries.servings * ?", factor))),
			userID, source.ID)); err != nil {
			return nil, nil, err
		}
		if _, err := db.Exec(ctx, tx, db.F("update planned_meals set ? where user_id = ? and food_id = ?",
			db.UpdateSet(db.PlannedMeals, js.NewObject("foodId", keeperID,
				"servings", db.F("planned_meals.servings * ?", factor),
				"cookedServings", db.F("planned_meals.cooked_servings * ?", factor))),
			userID, source.ID)); err != nil {
			return nil, nil, err
		}
		// Its foreign key restricts, so this has to run before the delete.
		if _, err := db.Exec(ctx, tx, db.F(`update supplement_ingredients set ? where food_id = ?
			and supplement_id in (select id from supplements where user_id = ?)`,
			db.UpdateSet(db.SupplementIngredients, js.NewObject("foodId", keeperID,
				"servings", db.F("supplement_ingredients.servings * ?", factor))),
			source.ID, userID)); err != nil {
			return nil, nil, err
		}
	}

	for _, source := range sources {
		ingredients, err := db.All[db.RecipeIngredientsRow](ctx, tx, db.F(`select ? from recipe_ingredients
			where recipe_ingredients.food_id = ? and recipe_ingredients.recipe_id in (select id from recipes where user_id = ?)`,
			db.RecipeIngredients.Columns("recipe_ingredients"), source.ID, userID))
		if err != nil {
			return nil, nil, err
		}
		for _, ingredient := range ingredients {
			quantity, unit := RescaleIngredient(ingredient.Quantity, ingredient.ServingUnit,
				source.ServingSize, source.ServingUnit, keeper.ServingSize, keeper.ServingUnit)
			if _, err := db.Exec(ctx, tx, db.F("update recipe_ingredients set ? where id = ?",
				db.UpdateSet(db.RecipeIngredients, js.NewObject("foodId", keeperID, "quantity", quantity, "servingUnit", unit)),
				ingredient.ID)); err != nil {
				return nil, nil, err
			}
		}
	}

	// The sources' labels go with their rows, so they are copied first.
	have, err := db.All[string](ctx, tx, db.F("select label from food_labels where food_id = ?", keeperID))
	if err != nil {
		return nil, nil, err
	}
	labelRows, err := db.All[db.FoodLabelsRow](ctx, tx, db.F("select ? from food_labels where ?",
		db.FoodLabels.Columns("food_labels"), db.In(db.Raw("food_labels.food_id"), unique)))
	if err != nil {
		return nil, nil, err
	}
	inserts := []*js.Object{}
	for _, r := range labelRows {
		if slices.Contains(have, r.Label) {
			continue
		}
		have = append(have, r.Label)
		inserts = append(inserts, js.NewObject("foodId", keeperID, "userId", userID,
			"label", r.Label, "source", r.Source, "confidence", r.Confidence))
	}
	if len(inserts) > 0 {
		if _, err := db.Exec(ctx, tx, db.InsertInto(db.FoodLabels, inserts...)); err != nil {
			return nil, nil, err
		}
	}

	// Before the keeper's update, which may take over a source's barcode.
	if _, err := db.Exec(ctx, tx, db.F("delete from foods where user_id = ? and ?",
		userID, db.In(db.Raw("id"), unique))); err != nil {
		return nil, nil, err
	}

	updated, err := db.One[Food](ctx, tx, db.F("update foods set ? where foods.id = ? and foods.user_id = ? returning ?",
		db.UpdateSet(db.Foods, merged.Set("updatedAt", now())), keeperID, userID, Columns()))
	if err != nil {
		return nil, nil, err
	}
	if updated == nil {
		return nil, nil, api.Fail(500, "Failed to update keeper food after merge")
	}

	// Every picture the merge dropped is unreferenced now.
	var orphaned []string
	drop := func(url *string) {
		if url != nil && (updated.ImageURL == nil || *url != *updated.ImageURL) {
			orphaned = append(orphaned, *url)
		}
	}
	for _, source := range sources {
		drop(source.ImageURL)
	}
	drop(keeper.ImageURL)
	return updated, orphaned, nil
}
