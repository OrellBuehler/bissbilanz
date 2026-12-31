package foods

import "github.com/OrellBuehler/bissbilanz/backend/internal/db"

// unitBase is the grams or millilitres of one unit, the factors of $lib/units.
func unitBase(column string) string {
	return `(CASE ` + column + `
		WHEN 'g' THEN 1
		WHEN 'kg' THEN 1000
		WHEN 'oz' THEN 28.349523125
		WHEN 'lb' THEN 453.59237
		WHEN 'ml' THEN 1
		WHEN 'cl' THEN 10
		WHEN 'l' THEN 1000
		WHEN 'fl_oz' THEN 29.5735295625
		WHEN 'cup' THEN 240
		WHEN 'tbsp' THEN 15
		WHEN 'tsp' THEN 5
	END)`
}

func isVolume(column string) string {
	return `(` + column + ` IN ('ml', 'cl', 'l', 'fl_oz', 'cup', 'tbsp', 'tsp'))`
}

// An ingredient's quantity in the food's own unit, taken as it is across mass
// and volume. It names recipe_ingredients and foods.
var converted = `(CASE
		WHEN ` + isVolume("recipe_ingredients.serving_unit") + ` = ` + isVolume("foods.serving_unit") + `
		THEN recipe_ingredients.quantity * ` + unitBase("recipe_ingredients.serving_unit") + ` / ` + unitBase("foods.serving_unit") + `
		ELSE recipe_ingredients.quantity
	END)`

// ConvertedIngredientQuantity is convertedIngredientQuantitySql.
func ConvertedIngredientQuantity() db.Frag { return db.Raw(converted) }

var macroNames = []string{"calories", "protein", "carbs", "fat", "fiber"}

// RecipeMacrosCTE is buildRecipeMacrosCte: `with recipe_macros as (...)`, the
// per serving macros of the user's recipes.
func RecipeMacrosCTE(userID string) db.Frag {
	sum := ""
	for _, name := range macroNames {
		sum += `, SUM(foods.` + name + ` * ` + converted + ` / NULLIF(foods.serving_size, 0)) / NULLIF(recipes.total_servings, 0) as rm_` + name
	}
	return db.F(`with recipe_macros as (
		select recipe_ingredients.recipe_id`+sum+`
		from recipe_ingredients
		inner join foods on foods.id = recipe_ingredients.food_id
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		where recipes.user_id = ?
		group by recipe_ingredients.recipe_id, recipes.total_servings)`, userID)
}

// RecipeMacros is macroAggregations for a statement that joins recipes,
// recipe_ingredients and foods and groups by the recipe.
func RecipeMacros() db.Frag {
	sum := make([]db.Frag, len(macroNames))
	for i, name := range macroNames {
		sum[i] = db.Raw(`COALESCE(SUM(foods.` + name + ` * ` + converted + ` / foods.serving_size), 0) as ` + name)
	}
	return db.Join(", ", sum...)
}

// Macros is what macroAggregations selects.
type Macros struct {
	Calories float64 `json:"calories" db:"calories"`
	Protein  float64 `json:"protein" db:"protein"`
	Carbs    float64 `json:"carbs" db:"carbs"`
	Fat      float64 `json:"fat" db:"fat"`
	Fiber    float64 `json:"fiber" db:"fiber"`
}
