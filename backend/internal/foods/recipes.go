package foods

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
)

// UnlinkUnreferencedUploads removes the uploads a recipe no longer uses, unless
// a step, recipe or food still points at them (a copied recipe shares its step
// images). Call it after the transaction.
func UnlinkUnreferencedUploads(ctx context.Context, urls []*string, userID string) error {
	seen := map[string]bool{}
	var unused []*string
	for _, url := range urls {
		if !isUpload(url) || seen[*url] {
			continue
		}
		seen[*url] = true
		used := false
		for _, table := range []string{"recipe_steps", "recipes", "foods"} {
			row, err := db.One[string](ctx, app.DB(), db.F("select id from ? where image_url = ? limit 1", db.Raw(table), *url))
			if err != nil {
				return err
			}
			used = used || row != nil
		}
		if !used {
			unused = append(unused, url)
		}
	}
	for _, url := range unused {
		unlinkUpload(ctx, url, userID)
	}
	return nil
}

// RecipeToInsert is toRecipeInsert: the row of a parsed recipeCreateSchema value.
func RecipeToInsert(userID string, data *js.Object) *js.Object {
	return js.NewObject(
		"userId", userID,
		"name", data.Get("name"),
		"totalServings", data.Get("totalServings"),
		"isFavorite", or(orNil(data, "isFavorite"), false),
		"rating", orNil(data, "rating"),
		"ratingNote", orNil(data, "ratingNote"),
		"imageUrl", orNil(data, "imageUrl"),
		"cookedWeight", orNil(data, "cookedWeight"),
	)
}

// ListRecipesOptions narrow ListRecipes. A nil Limit is no limit.
type ListRecipesOptions struct {
	Limit  *float64
	Offset float64
	// Query matches the name, then the English labels.
	Query     string
	MinLabels *float64
}

type RecipeSummary struct {
	ID            string   `json:"id" db:"id"`
	Name          string   `json:"name" db:"name"`
	TotalServings float64  `json:"totalServings" db:"total_servings"`
	IsFavorite    bool     `json:"isFavorite" db:"is_favorite"`
	Rating        *int     `json:"rating" db:"rating"`
	RatingNote    *string  `json:"ratingNote" db:"rating_note"`
	ImageURL      *string  `json:"imageUrl" db:"image_url"`
	CookedWeight  *float64 `json:"cookedWeight" db:"cooked_weight"`
	Macros
	StepCount int      `json:"stepCount" db:"step_count"`
	Labels    []string `json:"labels" db:"labels"`
}

type RecipeList struct {
	Items []RecipeSummary `json:"items"`
	Total int             `json:"total"`
}

const recipeColumns = `recipes.id, recipes.name, recipes.total_servings, recipes.is_favorite, recipes.rating,
	recipes.rating_note, recipes.image_url, recipes.cooked_weight`

// ListRecipes is listRecipes.
func ListRecipes(ctx context.Context, userID string, o ListRecipesOptions) (RecipeList, error) {
	query, pattern := searchPattern(o.Query)
	var match, nameMatch, count db.Frag
	if pattern != "" {
		nameMatch = db.F("recipes.name ilike ?", pattern)
		var labelMatch db.Frag
		if label := labels.Normalize(query); label != "" {
			labelMatch = db.F("exists (select 1 from recipe_labels where recipe_labels.recipe_id = recipes.id and recipe_labels.label = ?)", label)
		}
		match = db.Or(nameMatch, labelMatch)
	}
	if o.MinLabels != nil {
		count = db.F("(SELECT count(*) FROM recipe_labels rl WHERE rl.recipe_id = recipes.id) < ?", *o.MinLabels)
	}
	where := db.And(db.F("recipes.user_id = ?", userID), match, count)

	order := db.Raw("order by recipes.name")
	if pattern != "" {
		order = db.F("order by CASE WHEN ? THEN 0 ELSE 1 END, recipes.name", nameMatch)
	}
	var limit, offset db.Frag
	if o.Limit != nil {
		limit = db.F("limit ?", *o.Limit)
	}
	if o.Offset != 0 {
		offset = db.F("offset ?", o.Offset)
	}
	items, err := db.All[RecipeSummary](ctx, app.DB(), db.F(`
		select `+recipeColumns+`, ?,
			(SELECT count(*)::int FROM recipe_steps WHERE recipe_steps.recipe_id = recipes.id) as step_count,
			? as labels
		from recipes
		left join recipe_ingredients on recipe_ingredients.recipe_id = recipes.id
		left join foods on foods.id = recipe_ingredients.food_id
		where ?
		group by recipes.id`, RecipeMacros(), RecipeLabelsExpr(), where).Append(order, limit, offset))
	if err != nil {
		return RecipeList{}, err
	}
	total, err := countRows(ctx, app.DB(), db.F("select count(*) from recipes where ?", where))
	if err != nil {
		return RecipeList{}, err
	}
	return RecipeList{Items: nutrition.Round(items), Total: total}, nil
}

// RecipeIngredientNames is listRecipeIngredientNames: the food names of each
// recipe in ingredient order.
func RecipeIngredientNames(ctx context.Context, userID string, recipeIDs []string) (map[string][]string, error) {
	names := map[string][]string{}
	if len(recipeIDs) == 0 {
		return names, nil
	}
	rows, err := db.All[struct {
		RecipeID string `db:"recipe_id"`
		Name     string `db:"name"`
	}](ctx, app.DB(), db.F(`
		select recipe_ingredients.recipe_id, foods.name from recipe_ingredients
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		inner join foods on foods.id = recipe_ingredients.food_id
		where recipes.user_id = ? and ?
		order by recipe_ingredients.recipe_id, recipe_ingredients.sort_order`,
		userID, db.In(db.Raw("recipe_ingredients.recipe_id"), recipeIDs)))
	for _, r := range rows {
		names[r.RecipeID] = append(names[r.RecipeID], r.Name)
	}
	return names, err
}

// Ingredient is a parsed recipeIngredientSchema value.
type Ingredient struct {
	FoodID      string  `json:"foodId" db:"food_id"`
	Quantity    float64 `json:"quantity" db:"quantity"`
	ServingUnit string  `json:"servingUnit" db:"serving_unit"`
}

func objectsOf(v any) []*js.Object {
	items, _ := v.([]any)
	out := make([]*js.Object, 0, len(items))
	for _, item := range items {
		if o, ok := item.(*js.Object); ok {
			out = append(out, o)
		}
	}
	return out
}

func insertIngredients(ctx context.Context, tx *db.Tx, userID, recipeID string, ingredients []*js.Object) error {
	rows := make([]*js.Object, len(ingredients))
	for i, in := range ingredients {
		rows[i] = js.NewObject("recipeId", recipeID, "foodId", in.Get("foodId"), "quantity", in.Get("quantity"),
			"servingUnit", in.Get("servingUnit"), "sortOrder", i)
	}
	_, err := db.Exec(ctx, tx, db.InsertInto(db.RecipeIngredients, rows...))
	return err
}

// assertIngredients refuses foods the caller does not own and units that do
// not convert.
func assertIngredients(ctx context.Context, tx *db.Tx, userID string, ingredients []*js.Object) error {
	for _, in := range ingredients {
		foodID, _ := in.Get("foodId").(string)
		unit, _ := in.Get("servingUnit").(string)
		if err := ownership.AssertFoodForIngredient(ctx, tx, userID, foodID, unit); err != nil {
			return err
		}
	}
	return nil
}

func insertSteps(ctx context.Context, tx *db.Tx, recipeID string, steps []*js.Object) error {
	if len(steps) == 0 {
		return nil
	}
	rows := make([]*js.Object, len(steps))
	for i, step := range steps {
		rows[i] = js.NewObject("recipeId", recipeID, "sortOrder", i, "text", step.Get("text"), "imageUrl", orNil(step, "imageUrl"))
	}
	_, err := db.Exec(ctx, tx, db.InsertInto(db.RecipeSteps, rows...))
	return err
}

// CreateRecipe is createRecipe, which returns the bare row.
func CreateRecipe(ctx context.Context, userID string, payload any, editedAt *time.Time) (*db.RecipesRow, error) {
	data, err := parse("recipeCreateSchema", payload)
	if err != nil {
		return nil, err
	}
	var created *db.RecipesRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		row := RecipeToInsert(userID, data).Set("updatedAt", lww.Stamp(editedAt))
		var err error
		created, err = db.One[db.RecipesRow](ctx, tx, db.InsertInto(db.Recipes, row).Append(db.Recipes.Returning()))
		if err != nil {
			return err
		}
		if created == nil {
			return errors.New("Failed to create recipe")
		}
		ingredients := objectsOf(data.Get("ingredients"))
		if err := assertIngredients(ctx, tx, userID, ingredients); err != nil {
			return err
		}
		if err := insertIngredients(ctx, tx, userID, created.ID, ingredients); err != nil {
			return err
		}
		return insertSteps(ctx, tx, created.ID, objectsOf(data.Get("steps")))
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}

type RecipeStep struct {
	ID        string  `json:"id" db:"id"`
	SortOrder int     `json:"sortOrder" db:"sort_order"`
	Text      string  `json:"text" db:"text"`
	ImageURL  *string `json:"imageUrl" db:"image_url"`
}

type recipeHead struct {
	ID            string   `json:"id" db:"id"`
	UserID        string   `json:"userId" db:"user_id"`
	Name          string   `json:"name" db:"name"`
	TotalServings float64  `json:"totalServings" db:"total_servings"`
	IsFavorite    bool     `json:"isFavorite" db:"is_favorite"`
	Rating        *int     `json:"rating" db:"rating"`
	RatingNote    *string  `json:"ratingNote" db:"rating_note"`
	ImageURL      *string  `json:"imageUrl" db:"image_url"`
	CookedWeight  *float64 `json:"cookedWeight" db:"cooked_weight"`
	Macros
	Labels    []string   `json:"labels" db:"labels"`
	CreatedAt *time.Time `json:"createdAt" db:"created_at"`
	UpdatedAt *time.Time `json:"updatedAt" db:"updated_at"`
}

// Recipe is what getRecipe answers: the macros of the whole recipe and every
// further nutrient per serving.
type Recipe struct {
	recipeHead
	Ingredients []db.RecipeIngredientsRow `json:"ingredients"`
	Steps       []RecipeStep              `json:"steps"`
	Extended    *js.Object                `json:"extendedNutrientsPerServing"`
}

func extendedNutrients(ctx context.Context, userID, id string) (*js.Object, error) {
	fields := make([]db.Frag, len(nutrients.All))
	for i, n := range nutrients.All {
		fields[i] = db.Raw(`SUM(foods.` + n.DBColumn + ` * ` + converted + ` / NULLIF(foods.serving_size, 0)) / NULLIF(recipes.total_servings, 0) as ext_` + n.DBColumn)
	}
	row, err := db.One[*js.Object](ctx, app.DB(), db.F(`
		select ? from recipe_ingredients
		inner join foods on foods.id = recipe_ingredients.food_id
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		where recipe_ingredients.recipe_id = ? and recipes.user_id = ?
		group by recipes.total_servings`, db.Join(", ", fields...), id, userID))
	if err != nil {
		return nil, err
	}
	out := js.NewObject()
	for _, n := range nutrients.All {
		var v any
		if row != nil {
			v = (*row).Get("ext_" + n.DBColumn)
		}
		out.Set(n.Key, v)
	}
	return out, nil
}

// GetRecipe is getRecipe, nil for a recipe the user does not have.
func GetRecipe(ctx context.Context, userID, id string) (*Recipe, error) {
	head, err := db.One[recipeHead](ctx, app.DB(), db.F(`
		select `+recipeColumns+`, recipes.user_id, ?, ? as labels, recipes.created_at, recipes.updated_at
		from recipes
		left join recipe_ingredients on recipe_ingredients.recipe_id = recipes.id
		left join foods on foods.id = recipe_ingredients.food_id
		where recipes.id = ? and recipes.user_id = ?
		group by recipes.id`, RecipeMacros(), RecipeLabelsExpr(), id, userID))
	if err != nil {
		return nil, err
	}
	ingredients, err := db.All[db.RecipeIngredientsRow](ctx, app.DB(), db.F(
		"select ? from recipe_ingredients where recipe_id = ? order by sort_order", db.RecipeIngredients.Columns(""), id))
	if err != nil {
		return nil, err
	}
	steps, err := db.All[RecipeStep](ctx, app.DB(), db.F(
		"select id, sort_order, text, image_url from recipe_steps where recipe_id = ? order by sort_order", id))
	if err != nil {
		return nil, err
	}
	extended, err := extendedNutrients(ctx, userID, id)
	if err != nil || head == nil {
		return nil, err
	}
	out := nutrition.Round(Recipe{*head, ingredients, steps, extended})
	return &out, nil
}

// UpdateRecipe is updateRecipe. It returns nil when no row matched, or when a
// newer edit is stored.
func UpdateRecipe(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*db.RecipesRow, error) {
	data, err := parse("recipeUpdateSchema", payload)
	if err != nil {
		return nil, err
	}
	set := data.Clone()
	set.Delete("ingredients")
	set.Delete("steps")

	var updated *db.RecipesRow
	var superseded *string
	var dropped []*string
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		var previous *string
		if _, ok := set.Lookup("imageUrl"); ok {
			row, err := db.One[*string](ctx, tx, db.F("select image_url from recipes where id = ? and user_id = ?", id, userID))
			if err != nil {
				return err
			}
			if row != nil {
				previous = *row
			}
		}
		set.Set("updatedAt", lww.Stamp(editedAt))
		var err error
		updated, err = db.One[db.RecipesRow](ctx, tx, db.F("update recipes set ? where ? ?", db.UpdateSet(db.Recipes, set),
			db.And(db.F("recipes.id = ?", id), db.F("recipes.user_id = ?", userID), lww.Guard("recipes.updated_at", editedAt)),
			db.Recipes.Returning()))
		if err != nil || updated == nil {
			return err
		}
		if list, ok := data.Get("ingredients").([]any); ok {
			ingredients := objectsOf(list)
			if err := assertIngredients(ctx, tx, userID, ingredients); err != nil {
				return err
			}
			if _, err := db.Exec(ctx, tx, db.F("delete from recipe_ingredients where recipe_id = ?", id)); err != nil {
				return err
			}
			if err := insertIngredients(ctx, tx, userID, id, ingredients); err != nil {
				return err
			}
		}
		if list, ok := data.Get("steps").([]any); ok {
			steps := objectsOf(list)
			old, err := db.All[*string](ctx, tx, db.F("select image_url from recipe_steps where recipe_id = ?", id))
			if err != nil {
				return err
			}
			if _, err := db.Exec(ctx, tx, db.F("delete from recipe_steps where recipe_id = ?", id)); err != nil {
				return err
			}
			if err := insertSteps(ctx, tx, id, steps); err != nil {
				return err
			}
			for _, url := range old {
				kept := url != nil && slices.ContainsFunc(steps, func(s *js.Object) bool { return s.Get("imageUrl") == *url })
				if !kept {
					dropped = append(dropped, url)
				}
			}
		}
		// Only when the write landed and the image really changed.
		if previous != nil && *previous != "" && (updated.ImageURL == nil || *previous != *updated.ImageURL) {
			superseded = previous
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	// After the commit, so a rolled back update never destroys the file.
	if superseded != nil {
		unlinkUpload(ctx, superseded, userID)
	}
	if len(dropped) > 0 {
		if err := UnlinkUnreferencedUploads(ctx, dropped, userID); err != nil {
			return nil, err
		}
	}
	return updated, nil
}

// DeleteRecipe is deleteRecipe: force takes the recipe's entries with it.
func DeleteRecipe(ctx context.Context, userID, id string, force bool) (DeleteResult, error) {
	var result DeleteResult
	var image *string
	var stepImages []*string
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		entries, err := countRows(ctx, tx, db.F("select count(*) from food_entries where recipe_id = ? and user_id = ?", id, userID))
		if err != nil {
			return err
		}
		if entries > 0 && !force {
			result = DeleteResult{Blocked: true, EntryCount: entries}
			return nil
		}
		if entries > 0 {
			if _, err := db.Exec(ctx, tx, db.F("delete from food_entries where recipe_id = ? and user_id = ?", id, userID)); err != nil {
				return err
			}
		}
		steps, err := db.All[*string](ctx, tx, db.F(`
			select recipe_steps.image_url from recipe_steps
			inner join recipes on recipes.id = recipe_steps.recipe_id
			where recipe_steps.recipe_id = ? and recipes.user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		deleted, err := db.One[*string](ctx, tx, db.F("delete from recipes where id = ? and user_id = ? returning image_url", id, userID))
		if err != nil {
			return err
		}
		if deleted != nil {
			image, stepImages = *deleted, steps
		}
		return nil
	})
	if err != nil {
		return DeleteResult{}, err
	}
	// After the commit, so a rolled back delete never destroys the file.
	if !result.Blocked {
		unlinkUpload(ctx, image, userID)
		if err := UnlinkUnreferencedUploads(ctx, stepImages, userID); err != nil {
			return DeleteResult{}, err
		}
	}
	return result, nil
}

// IncludedRecipe is a recipe to take the ingredients of, by servings or grams.
type IncludedRecipe struct {
	RecipeID        string
	Servings, Grams *float64
}

// ExpandIncludedRecipes is expandIncludedRecipes: the scaled ingredients of the
// included recipes.
func ExpandIncludedRecipes(ctx context.Context, userID string, includes []IncludedRecipe) ([]Ingredient, error) {
	out := []Ingredient{}
	for _, include := range includes {
		if err := ownership.AssertRecipe(ctx, app.DB(), userID, include.RecipeID); err != nil {
			return nil, err
		}
		recipe, err := db.One[struct {
			TotalServings float64  `db:"total_servings"`
			CookedWeight  *float64 `db:"cooked_weight"`
		}](ctx, app.DB(), db.F("select total_servings, cooked_weight from recipes where id = ? and user_id = ? limit 1",
			include.RecipeID, userID))
		if err != nil {
			return nil, err
		}
		if recipe == nil {
			return nil, api.Fail(404, "Recipe not found")
		}
		mode, amount := "servings", 0.0
		if include.Grams != nil {
			mode, amount = "grams", *include.Grams
		} else if include.Servings != nil {
			amount = *include.Servings
		}
		if mode == "grams" && !(recipe.CookedWeight != nil && *recipe.CookedWeight > 0) {
			return nil, api.Fail(400, "Recipe "+include.RecipeID+" has no cookedWeight, so it cannot be included by grams; pass servings instead")
		}
		factor, ok := nutrition.RecipeScaleFactor(recipe.TotalServings, recipe.CookedWeight, amount, mode)
		if !ok {
			return nil, api.Fail(400, "Recipe "+include.RecipeID+": amount must be a positive number of servings or grams")
		}
		rows, err := db.All[Ingredient](ctx, app.DB(), db.F(
			"select food_id, quantity, serving_unit from recipe_ingredients where recipe_id = ? order by sort_order", include.RecipeID))
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			r.Quantity = nutrition.ScaleQuantity(r.Quantity, factor)
			out = append(out, r)
		}
	}
	return out, nil
}
