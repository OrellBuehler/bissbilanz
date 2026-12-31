package foodpackage

import (
	"context"
	"encoding/base64"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

type importContext struct {
	foods   []*existingFood
	recipes []*existingRecipe
}

type counted struct {
	ID    string `db:"id"`
	Count int    `db:"count"`
}

// loadContext is everything the matcher needs about the importer.
func loadContext(ctx context.Context, userID string) (*importContext, error) {
	out := &importContext{}
	foodRows, err := db.All[existingFood](ctx, app.DB(), db.F(
		`select id, name, brand, barcode, serving_unit, kind, updated_at from foods where user_id = ?`, userID))
	if err != nil {
		return nil, err
	}
	recipeRows, err := db.All[existingRecipe](ctx, app.DB(), db.F(
		`select id, name, updated_at from recipes where user_id = ?`, userID))
	if err != nil {
		return nil, err
	}
	for i := range foodRows {
		out.foods = append(out.foods, &foodRows[i])
	}
	for i := range recipeRows {
		out.recipes = append(out.recipes, &recipeRows[i])
	}
	counts := func(query string) (map[string]int, error) {
		rows, err := db.All[counted](ctx, app.DB(), db.F(query, userID))
		if err != nil {
			return nil, err
		}
		byID := make(map[string]int, len(rows))
		for _, row := range rows {
			byID[row.ID] = row.Count
		}
		return byID, nil
	}
	entries, err := counts(`select food_id as id, count(*) as count from food_entries
		where user_id = ? and food_id is not null group by food_id`)
	if err != nil {
		return nil, err
	}
	inRecipes, err := counts(`select recipe_ingredients.food_id as id, count(*) as count from recipe_ingredients
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		where recipes.user_id = ? group by recipe_ingredients.food_id`)
	if err != nil {
		return nil, err
	}
	recipeEntries, err := counts(`select recipe_id as id, count(*) as count from food_entries
		where user_id = ? and recipe_id is not null group by recipe_id`)
	if err != nil {
		return nil, err
	}
	for _, food := range out.foods {
		food.EntryCount, food.RecipeCount = entries[food.ID], inRecipes[food.ID]
	}
	for _, recipe := range out.recipes {
		recipe.EntryCount = recipeEntries[recipe.ID]
	}
	return out, nil
}

type itemSummary struct {
	Name        string   `json:"name"`
	Brand       *string  `json:"brand"`
	ServingSize float64  `json:"servingSize"`
	ServingUnit string   `json:"servingUnit"`
	Calories    float64  `json:"calories"`
	Protein     float64  `json:"protein"`
	Carbs       float64  `json:"carbs"`
	Fat         float64  `json:"fat"`
	Fiber       float64  `json:"fiber"`
	Barcode     *string  `json:"barcode"`
	Labels      []string `json:"labels"`
	ImageURL    *string  `json:"imageUrl"`
}

type existingItem struct {
	ID string `json:"id"`
	itemSummary
	EntryCount  int `json:"entryCount"`
	RecipeCount int `json:"recipeCount"`
}

type namedFood struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Brand *string `json:"brand"`
}

type foodConflictPreview struct {
	Ref         string       `json:"ref"`
	Reason      string       `json:"reason"`
	Incoming    itemSummary  `json:"incoming"`
	Existing    existingItem `json:"existing"`
	AlsoMatches []namedFood  `json:"alsoMatches"`
	Allowed     []string     `json:"allowed"`
	Notes       []string     `json:"notes"`
	TargetGroup *string      `json:"targetGroup"`
}

type recipeSummary struct {
	Name          string   `json:"name"`
	TotalServings float64  `json:"totalServings"`
	CookedWeight  *float64 `json:"cookedWeight"`
	Ingredients   []string `json:"ingredients"`
	ImageURL      *string  `json:"imageUrl"`
}

type existingRecipeItem struct {
	ID string `json:"id"`
	recipeSummary
	EntryCount int `json:"entryCount"`
}

type recipeConflictPreview struct {
	Ref      string             `json:"ref"`
	Incoming recipeSummary      `json:"incoming"`
	Existing existingRecipeItem `json:"existing"`
	Allowed  []string           `json:"allowed"`
	Notes    []string           `json:"notes"`
}

type refName struct {
	Ref  string `json:"ref"`
	Name string `json:"name"`
}

type newFoodItem struct {
	Ref         string    `json:"ref"`
	Role        string    `json:"role"`
	Name        string    `json:"name"`
	Brand       *string   `json:"brand"`
	ServingSize float64   `json:"servingSize"`
	ServingUnit string    `json:"servingUnit"`
	Calories    float64   `json:"calories"`
	Recipes     []refName `json:"recipes"`
}

type sample struct {
	Ref      string  `json:"ref"`
	Name     string  `json:"name"`
	Brand    *string `json:"brand"`
	Calories float64 `json:"calories"`
}

type preview struct {
	// head is every property before conflicts.
	head    *js.Object
	foods   []foodConflictPreview
	recipes []recipeConflictPreview
}

func round1(value float64) float64 { return js.Round(value*10) / 10 }

// packageImageURL is the public image URL a package may carry: an Open Food
// Facts image over https. Our own relative paths never travel.
func packageImageURL(value *string) *string {
	if value == nil || strings.HasPrefix(*value, "/") {
		return nil
	}
	url, ok := weburl.Parse(*value)
	if ok && url.Scheme == "https" && (url.Hostname == "images.openfoodfacts.org" || url.Hostname == "images.openfoodfacts.net") {
		return value
	}
	return nil
}

func incomingFood(food *packageFood, thumbnail *string) itemSummary {
	image := thumbnail
	if image == nil {
		image = packageImageURL(food.ImageURL)
	}
	return itemSummary{
		Name: food.Name, Brand: food.Brand, ServingSize: food.ServingSize, ServingUnit: food.ServingUnit,
		Calories: round1(food.Calories), Protein: round1(food.Protein), Carbs: round1(food.Carbs),
		Fat: round1(food.Fat), Fiber: round1(food.Fiber), Barcode: trimmed(food.Barcode),
		Labels: food.Labels, ImageURL: image,
	}
}

func thumbnails(ctx context.Context, pkg *packageFile, paths []string) (map[string]string, error) {
	found, err := pkg.readImages(capped(unique(paths), maxThumbnails))
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for path, data := range found {
		webp, err := images.RenderThumbnail(ctx, data, images.Options{MaxDim: 96, Quality: 60})
		if err != nil {
			report.Error(ctx, err, report.Warning)
			continue
		}
		out[path] = "data:image/webp;base64," + base64.StdEncoding.EncodeToString(webp)
	}
	return out, nil
}

// plan is the preview of an import: what is new, what conflicts, what is wrong.
func plan(ctx context.Context, userID string, pkg *packageFile) (*preview, error) {
	m := &pkg.manifest
	current, err := loadContext(ctx, userID)
	if err != nil {
		return nil, err
	}
	matched := match(m, current.foods, current.recipes)
	foodsByRef, recipesByRef := m.foodsByRef(), m.recipesByRef()

	var foodIDs, recipeIDs []string
	for _, conflict := range matched.foodConflicts {
		foodIDs = append(append(foodIDs, conflict.existingID), conflict.alsoMatches...)
	}
	for _, conflict := range matched.recipeConflicts {
		recipeIDs = append(recipeIDs, conflict.existingID)
	}
	foodRows, err := collect(unique(foodIDs), func(part []string) ([]foods.Food, error) {
		return db.All[foods.Food](ctx, app.DB(), db.F("select ? from foods where user_id = ? and ?",
			foods.Columns(), userID, db.In(db.Raw("foods.id"), part)))
	})
	if err != nil {
		return nil, err
	}
	existingFoods := map[string]*foods.Food{}
	for i := range foodRows {
		existingFoods[foodRows[i].ID] = &foodRows[i]
	}
	counts := map[string]*existingFood{}
	for _, food := range current.foods {
		counts[food.ID] = food
	}

	recipeRows, err := collect(recipeIDs, func(part []string) ([]db.RecipesRow, error) {
		return db.All[db.RecipesRow](ctx, app.DB(), db.F("select ? from recipes where user_id = ? and ?",
			db.Recipes.Columns("recipes"), userID, db.In(db.Raw("recipes.id"), part)))
	})
	if err != nil {
		return nil, err
	}
	type ingredientName struct {
		RecipeID string `db:"recipe_id"`
		Name     string `db:"name"`
	}
	ingredientRows, err := collect(recipeIDs, func(part []string) ([]ingredientName, error) {
		return db.All[ingredientName](ctx, app.DB(), db.F(`select recipe_ingredients.recipe_id, foods.name from recipe_ingredients
			inner join foods on foods.id = recipe_ingredients.food_id where ? order by recipe_ingredients.sort_order`,
			db.In(db.Raw("recipe_ingredients.recipe_id"), part)))
	})
	if err != nil {
		return nil, err
	}
	existingRecipes := map[string]db.RecipesRow{}
	for _, row := range recipeRows {
		existingRecipes[row.ID] = row
	}
	recipeEntries := map[string]int{}
	for _, row := range current.recipes {
		recipeEntries[row.ID] = row.EntryCount
	}

	var paths []string
	for _, conflict := range matched.foodConflicts {
		if image := foodsByRef[conflict.ref].Image; image != nil {
			paths = append(paths, *image)
		}
	}
	for _, conflict := range matched.recipeConflicts {
		if image := recipesByRef[conflict.ref].Image; image != nil {
			paths = append(paths, *image)
		}
	}
	thumbs, err := thumbnails(ctx, pkg, paths)
	if err != nil {
		return nil, err
	}
	thumbFor := func(path *string) *string {
		if path == nil {
			return nil
		}
		if thumb, ok := thumbs[*path]; ok {
			return &thumb
		}
		return nil
	}

	out := &preview{foods: []foodConflictPreview{}, recipes: []recipeConflictPreview{}}
	for _, conflict := range matched.foodConflicts {
		food := foodsByRef[conflict.ref]
		row := existingFoods[conflict.existingID]
		entry := foodConflictPreview{
			Ref: conflict.ref, Reason: conflict.reason, Incoming: incomingFood(food, thumbFor(food.Image)),
			Existing: existingItem{ID: row.ID, itemSummary: itemSummary{
				Name: row.Name, Brand: row.Brand, ServingSize: row.ServingSize, ServingUnit: row.ServingUnit,
				Calories: round1(row.Calories), Protein: round1(row.Protein), Carbs: round1(row.Carbs),
				Fat: round1(row.Fat), Fiber: round1(row.Fiber), Barcode: row.Barcode,
				Labels: append([]string{}, row.Labels...), ImageURL: row.ImageURL,
			}},
			AlsoMatches: []namedFood{}, Allowed: conflict.allowed, Notes: conflict.notes, TargetGroup: conflict.targetGroup,
		}
		if stats := counts[conflict.existingID]; stats != nil {
			entry.Existing.EntryCount, entry.Existing.RecipeCount = stats.EntryCount, stats.RecipeCount
		}
		for _, id := range conflict.alsoMatches {
			if also := existingFoods[id]; also != nil {
				entry.AlsoMatches = append(entry.AlsoMatches, namedFood{also.ID, also.Name, also.Brand})
			}
		}
		out.foods = append(out.foods, entry)
	}

	for _, conflict := range matched.recipeConflicts {
		recipe := recipesByRef[conflict.ref]
		row := existingRecipes[conflict.existingID]
		incoming := recipeSummary{Name: recipe.Name, TotalServings: recipe.TotalServings,
			CookedWeight: recipe.CookedWeight, Ingredients: []string{}, ImageURL: thumbFor(recipe.Image)}
		for _, ingredient := range recipe.Ingredients {
			incoming.Ingredients = append(incoming.Ingredients, foodsByRef[ingredient.Food].Name)
		}
		existing := existingRecipeItem{ID: row.ID, EntryCount: recipeEntries[row.ID], recipeSummary: recipeSummary{
			Name: row.Name, TotalServings: row.TotalServings, CookedWeight: row.CookedWeight,
			Ingredients: []string{}, ImageURL: row.ImageURL,
		}}
		for _, ingredient := range ingredientRows {
			if ingredient.RecipeID == row.ID {
				existing.Ingredients = append(existing.Ingredients, ingredient.Name)
			}
		}
		out.recipes = append(out.recipes, recipeConflictPreview{Ref: conflict.ref, Incoming: incoming,
			Existing: existing, Allowed: conflict.allowed, Notes: conflict.notes})
	}

	usedBy := map[string][]refName{}
	pictures, withImage := 0, func(path *string) int {
		if path != nil {
			return 1
		}
		return 0
	}
	for _, food := range m.Foods {
		pictures += withImage(food.Image)
	}
	for _, recipe := range m.Recipes {
		pictures += withImage(recipe.Image)
		for _, step := range recipe.Steps {
			pictures += withImage(step.Image)
		}
		if matched.invalid[recipe.Ref] {
			continue
		}
		var refs []string
		for _, ingredient := range recipe.Ingredients {
			refs = append(refs, ingredient.Food)
		}
		for _, ref := range unique(refs) {
			usedBy[ref] = append(usedBy[ref], refName{recipe.Ref, recipe.Name})
		}
	}

	items, samples, ingredientSamples := []newFoodItem{}, []sample{}, []sample{}
	for _, ref := range matched.newFoodRefs {
		food := foodsByRef[ref]
		entry := sample{food.Ref, food.Name, food.Brand, round1(food.Calories)}
		if food.Role == "ingredient" {
			ingredientSamples = append(ingredientSamples, entry)
		} else {
			samples = append(samples, entry)
		}
		// An ingredient-only food no importable recipe uses is never created.
		recipes := usedBy[ref]
		if food.Role != "selected" && recipes == nil {
			continue
		}
		if recipes == nil {
			recipes = []refName{}
		}
		items = append(items, newFoodItem{food.Ref, food.Role, food.Name, food.Brand, food.ServingSize,
			food.ServingUnit, round1(food.Calories), recipes})
	}
	newFoods := js.NewObject(
		"count", len(matched.newFoodRefs),
		"ingredientOnly", len(ingredientSamples),
		"samples", capped(append(samples, ingredientSamples...), maxSamples),
		"items", capped(items, maxPreviewItems),
	)
	if len(items) > maxPreviewItems {
		newFoods.Set("itemsTruncated", true)
	}
	recipeSamples := []refName{}
	for _, ref := range capped(matched.newRecipeRefs, maxSamples) {
		recipeSamples = append(recipeSamples, refName{ref, recipesByRef[ref].Name})
	}

	out.head = js.NewObject(
		"packageHash", pkg.hash,
		"formatVersion", m.FormatVersion,
		"exportedAt", m.ExportedAt,
		"totals", js.NewObject("foods", len(m.Foods), "recipes", len(m.Recipes), "images", pictures),
		"newFoods", newFoods,
		"newRecipes", js.NewObject("count", len(matched.newRecipeRefs), "samples", recipeSamples),
		"issues", append([]issue{}, capped(matched.issues, maxIssues)...),
	)
	return out, nil
}

const jsonRows = 500

func writeArray[T any](write func([]byte) error, rows []T) error {
	if err := write([]byte("[")); err != nil {
		return err
	}
	for offset := 0; offset < len(rows); offset += jsonRows {
		part := js.Stringify(rows[offset:min(offset+jsonRows, len(rows))])
		part = part[1 : len(part)-1]
		if offset > 0 {
			part = append([]byte(","), part...)
		}
		if err := write(part); err != nil {
			return err
		}
	}
	return write([]byte("]"))
}

// write sends the preview as JSON piece by piece: thousands of conflicts are
// megabytes of text.
func (p *preview) write(write func([]byte) error) error {
	head := js.Stringify(p.head)
	if err := write(append(head[:len(head)-1], `,"conflicts":{"foods":`...)); err != nil {
		return err
	}
	if err := writeArray(write, p.foods); err != nil {
		return err
	}
	if err := write([]byte(`,"recipes":`)); err != nil {
		return err
	}
	if err := writeArray(write, p.recipes); err != nil {
		return err
	}
	return write([]byte("}}"))
}
