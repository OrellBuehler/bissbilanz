package foodpackage

import (
	"cmp"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

type existingFood struct {
	ID          string     `json:"id" db:"id"`
	Name        string     `json:"name" db:"name"`
	Brand       *string    `json:"brand" db:"brand"`
	Barcode     *string    `json:"barcode" db:"barcode"`
	ServingUnit string     `json:"servingUnit" db:"serving_unit"`
	Kind        string     `json:"kind" db:"kind"`
	UpdatedAt   *time.Time `json:"updatedAt" db:"updated_at"`
	EntryCount  int        `json:"entryCount" db:"-"`
	RecipeCount int        `json:"recipeCount" db:"-"`
}

type existingRecipe struct {
	ID         string     `json:"id" db:"id"`
	Name       string     `json:"name" db:"name"`
	UpdatedAt  *time.Time `json:"updatedAt" db:"updated_at"`
	EntryCount int        `json:"entryCount" db:"-"`
}

type foodConflict struct {
	ref, reason, existingID string
	alsoMatches             []string
	allowed, notes          []string
	// targetGroup is set when several incoming foods hit one existing food: only
	// one may replace it.
	targetGroup *string
}

type recipeConflict struct {
	ref, existingID string
	allowed, notes  []string
}

type issue struct {
	Ref     string `json:"ref"`
	Message string `json:"message"`
}

type matchResult struct {
	// barcodes is what each incoming food would be stored with.
	barcodes        map[string]*string
	foodConflicts   []*foodConflict
	newFoodRefs     []string
	recipeConflicts []*recipeConflict
	newRecipeRefs   []string
	// invalid are the recipes that cannot be rebuilt.
	invalid map[string]bool
	issues  []issue
}

func allActions() []string { return []string{"skip", "replace", "keep_both"} }

// best is the first row by last update, then id.
func best[T any](rows []T, key func(T) (*time.Time, string)) []T {
	millis := func(t *time.Time) int64 {
		if t == nil {
			return 0
		}
		return t.UnixMilli()
	}
	out := slices.Clone(rows)
	slices.SortStableFunc(out, func(a, b T) int {
		at, aid := key(a)
		bt, bid := key(b)
		return cmp.Or(cmp.Compare(millis(bt), millis(at)), intl.LocaleCompare(aid, bid))
	})
	return out
}

func foodOrder(f *existingFood) (*time.Time, string)     { return f.UpdatedAt, f.ID }
func recipeOrder(r *existingRecipe) (*time.Time, string) { return r.UpdatedAt, r.ID }

func (m *manifest) foodsByRef() map[string]*packageFood {
	out := make(map[string]*packageFood, len(m.Foods))
	for _, food := range m.Foods {
		out[food.Ref] = food
	}
	return out
}

func (m *manifest) recipesByRef() map[string]*packageRecipe {
	out := make(map[string]*packageRecipe, len(m.Recipes))
	for _, recipe := range m.Recipes {
		out[recipe.Ref] = recipe
	}
	return out
}

// match compares a package with the importer's foods and recipes. A food
// conflicts when its barcode or its name and brand match an existing one; the
// barcode is the stronger identity.
func match(m *manifest, existingFoods []*existingFood, existingRecipes []*existingRecipe) *matchResult {
	out := &matchResult{barcodes: map[string]*string{}, invalid: map[string]bool{}}
	report := func(ref, message string) { out.issues = append(out.issues, issue{ref, message}) }
	foodsByRef := m.foodsByRef()

	for _, recipe := range m.Recipes {
		if len(recipe.Ingredients) == 0 {
			out.invalid[recipe.Ref] = true
			report(recipe.Ref, `"`+recipe.Name+`": the recipe has no ingredients`)
			continue
		}
		for _, ingredient := range recipe.Ingredients {
			food := foodsByRef[ingredient.Food]
			if food == nil {
				out.invalid[recipe.Ref] = true
				report(recipe.Ref, `"`+recipe.Name+`": an ingredient is missing`)
				break
			}
			if !nutrition.SameDimension(ingredient.ServingUnit, food.ServingUnit) {
				out.invalid[recipe.Ref] = true
				report(recipe.Ref, `"`+recipe.Name+`": ingredient "`+food.Name+`" uses an incompatible unit`)
				break
			}
		}
	}

	byBarcode := map[string][]*existingFood{}
	byName := map[string][]*existingFood{}
	byID := map[string]*existingFood{}
	for _, food := range existingFoods {
		byID[food.ID] = food
		if barcode := trimmed(food.Barcode); barcode != nil {
			byBarcode[*barcode] = append(byBarcode[*barcode], food)
		}
		if food.Kind == "food" {
			key := foodKey(food.Name, food.Brand)
			byName[key] = append(byName[key], food)
		}
	}

	seen := map[string]bool{}
	for _, food := range m.Foods {
		barcode := trimmed(food.Barcode)
		if barcode != nil && seen[*barcode] {
			report(food.Ref, `"`+food.Name+`": barcode `+*barcode+` appears twice in the package and was removed`)
			barcode = nil
		}
		var barcodeMatch *existingFood
		if barcode != nil {
			seen[*barcode] = true
			if rows := best(byBarcode[*barcode], foodOrder); len(rows) > 0 {
				barcodeMatch = rows[0]
			}
		}
		if barcodeMatch != nil && barcodeMatch.Kind != "food" {
			// Supplements never conflict; the barcode just cannot be taken twice.
			report(food.Ref, `"`+food.Name+`": barcode `+*barcode+` is used by one of your supplements and was removed`)
			barcode, barcodeMatch = nil, nil
		}
		out.barcodes[food.Ref] = barcode

		nameMatches := best(byName[foodKey(food.Name, food.Brand)], foodOrder)
		primary := barcodeMatch
		if primary == nil && len(nameMatches) > 0 {
			primary = nameMatches[0]
		}
		if primary == nil {
			out.newFoodRefs = append(out.newFoodRefs, food.Ref)
			continue
		}

		conflict := &foodConflict{ref: food.Ref, reason: "name_brand", existingID: primary.ID,
			alsoMatches: []string{}, allowed: allActions(), notes: []string{}}
		nameHits := false
		for _, row := range nameMatches {
			if row.ID == primary.ID {
				nameHits = true
			} else {
				conflict.alsoMatches = append(conflict.alsoMatches, row.ID)
			}
		}
		if barcodeMatch != nil {
			conflict.reason = "barcode"
			if nameHits {
				conflict.reason = "barcode_and_name"
			}
		}
		if primary.RecipeCount > 0 && !nutrition.SameDimension(primary.ServingUnit, food.ServingUnit) {
			// The user's own recipes measure this food in the old dimension.
			conflict.allowed = []string{"skip", "keep_both"}
			conflict.notes = append(conflict.notes, "replace_unit_blocked")
		} else if primary.EntryCount > 0 || primary.RecipeCount > 0 {
			conflict.notes = append(conflict.notes, "replace_changes_history")
		}
		if conflict.reason != "name_brand" {
			conflict.notes = append(conflict.notes, "barcode_dropped_on_keep_both")
		}
		out.foodConflicts = append(out.foodConflicts, conflict)
	}

	targets := map[string]int{}
	for _, conflict := range out.foodConflicts {
		targets[conflict.existingID]++
	}
	byRef := map[string]*foodConflict{}
	for _, conflict := range out.foodConflicts {
		byRef[conflict.ref] = conflict
		if targets[conflict.existingID] > 1 {
			conflict.targetGroup = &conflict.existingID
			conflict.notes = append(conflict.notes, "shared_target")
		}
	}

	// Skipping a food maps the package's recipes onto the existing one, which only
	// works when the quantities are of the same dimension.
	for _, recipe := range m.Recipes {
		if out.invalid[recipe.Ref] {
			continue
		}
		for _, ingredient := range recipe.Ingredients {
			conflict := byRef[ingredient.Food]
			if conflict == nil {
				continue
			}
			if !nutrition.SameDimension(ingredient.ServingUnit, byID[conflict.existingID].ServingUnit) &&
				!slices.Contains(conflict.notes, "skip_may_copy_for_recipe") {
				conflict.notes = append(conflict.notes, "skip_may_copy_for_recipe")
			}
		}
	}

	recipesByName := map[string][]*existingRecipe{}
	for _, recipe := range existingRecipes {
		key := normalize(recipe.Name)
		recipesByName[key] = append(recipesByName[key], recipe)
	}
	recipeTargets := map[string]int{}
	for _, recipe := range m.Recipes {
		if out.invalid[recipe.Ref] {
			continue
		}
		rows := best(recipesByName[normalize(recipe.Name)], recipeOrder)
		if len(rows) == 0 {
			out.newRecipeRefs = append(out.newRecipeRefs, recipe.Ref)
			continue
		}
		conflict := &recipeConflict{ref: recipe.Ref, existingID: rows[0].ID, allowed: allActions(), notes: []string{}}
		if rows[0].EntryCount > 0 {
			conflict.notes = append(conflict.notes, "replace_changes_history")
		}
		recipeTargets[rows[0].ID]++
		out.recipeConflicts = append(out.recipeConflicts, conflict)
	}
	for _, conflict := range out.recipeConflicts {
		if recipeTargets[conflict.existingID] > 1 {
			conflict.notes = append(conflict.notes, "shared_target")
		}
	}
	return out
}

type foodOp struct {
	kind string // insert, replace or skip
	food *packageFood
	// barcode of an insert or replace, id of a replace or skip.
	barcode  *string
	id       string
	keptBoth bool
}

type recipeOp struct {
	kind     string
	recipe   *packageRecipe
	id       string
	keptBoth bool
}

type operations struct {
	// foods are in the order of the writes; a pruned one is nil.
	foods   []*foodOp
	recipes []*recipeOp
	issues  []issue
}

type resolution struct {
	Ref        string `json:"ref"`
	Action     string `json:"action"`
	ExistingID string `json:"existingId"`
}

type mapping struct {
	Ref    string `json:"ref"`
	FoodID string `json:"foodId"`
}

type resolutions struct {
	PackageHash string       `json:"packageHash"`
	Foods       []resolution `json:"foods"`
	Recipes     []resolution `json:"recipes"`
	Mappings    []mapping    `json:"mappings"`
}

const stalePreview = "stale_preview"

func take(chosen map[string]resolution, ref, existingID string, allowed []string) (string, error) {
	// The database changed since the preview, or the client left a conflict out.
	r, ok := chosen[ref]
	if !ok || r.ExistingID != existingID {
		return "", api.Fail(409, stalePreview)
	}
	if !slices.Contains(allowed, r.Action) {
		return "", api.Fail(400, `"`+r.Action+`" is not allowed for `+ref)
	}
	return r.Action, nil
}

func byRef(list []resolution) map[string]resolution {
	out := make(map[string]resolution, len(list))
	for _, r := range list {
		out[r.Ref] = r
	}
	return out
}

// resolve applies the user's choices to a match, giving the writes to make.
func resolve(m *manifest, matched *matchResult, chosen *resolutions, existingFoods []*existingFood) (*operations, error) {
	out := &operations{}
	report := func(ref, message string) { out.issues = append(out.issues, issue{ref, message}) }
	foodsByRef := m.foodsByRef()
	byID := map[string]*existingFood{}
	for _, food := range existingFoods {
		byID[food.ID] = food
	}
	foodChoices, recipeChoices := byRef(chosen.Foods), byRef(chosen.Recipes)

	at := map[string]int{}
	set := func(op *foodOp) {
		if i, ok := at[op.food.Ref]; ok {
			out.foods[i] = op
			return
		}
		at[op.food.Ref] = len(out.foods)
		out.foods = append(out.foods, op)
	}
	for _, ref := range matched.newFoodRefs {
		set(&foodOp{kind: "insert", food: foodsByRef[ref], barcode: matched.barcodes[ref]})
	}

	reasons := map[string]string{}
	replaced := map[string]bool{}
	unitAfterReplace := map[string]string{}
	resolved := 0
	for _, conflict := range matched.foodConflicts {
		food := foodsByRef[conflict.ref]
		reasons[conflict.ref] = conflict.reason
		action, err := take(foodChoices, conflict.ref, conflict.existingID, conflict.allowed)
		if err != nil {
			return nil, err
		}
		resolved++
		if action == "replace" && replaced[conflict.existingID] {
			report(conflict.ref, `"`+food.Name+`": another food in the package already replaces the same food — skipped`)
			action = "skip"
		}
		barcode := matched.barcodes[conflict.ref]
		switch action {
		case "replace":
			replaced[conflict.existingID] = true
			unitAfterReplace[conflict.existingID] = food.ServingUnit
			set(&foodOp{kind: "replace", food: food, barcode: barcode, id: conflict.existingID})
		case "keep_both":
			if conflict.reason != "name_brand" {
				barcode = nil
			}
			set(&foodOp{kind: "insert", food: food, barcode: barcode, keptBoth: true})
		default:
			set(&foodOp{kind: "skip", food: food, id: conflict.existingID})
		}
	}
	// A choice for a ref that is no conflict any more would be ignored silently.
	if resolved != len(foodChoices) {
		return nil, api.Fail(409, stalePreview)
	}

	// Mappings come after the conflicts, so that a food which became a conflict
	// since the preview reports a stale preview rather than a bad request.
	newRefs := map[string]bool{}
	for _, ref := range matched.newFoodRefs {
		newRefs[ref] = true
	}
	mapped := map[string]bool{}
	for _, entry := range chosen.Mappings {
		food := foodsByRef[entry.Ref]
		refuse := func(why string) (*operations, error) { return nil, api.Fail(400, "Cannot map "+entry.Ref+": "+why) }
		if food == nil {
			return refuse("it is not in the package")
		}
		if !newRefs[entry.Ref] {
			return refuse("it matches one of your foods, resolve it instead")
		}
		if mapped[entry.Ref] {
			return nil, api.Fail(400, entry.Ref+" is mapped more than once")
		}
		mapped[entry.Ref] = true
		target := byID[entry.FoodID]
		if target == nil || target.Kind != "food" {
			return refuse("the chosen food was not found")
		}
		unit, ok := unitAfterReplace[target.ID]
		if !ok {
			unit = target.ServingUnit
		}
		for _, recipe := range m.Recipes {
			if matched.invalid[recipe.Ref] {
				continue
			}
			for _, ingredient := range recipe.Ingredients {
				if ingredient.Food == entry.Ref && !nutrition.SameDimension(ingredient.ServingUnit, unit) {
					return refuse(`"` + target.Name + `" uses a unit that does not fit "` + recipe.Name + `"`)
				}
			}
		}
		set(&foodOp{kind: "skip", food: food, id: target.ID})
	}

	recipesByRef := m.recipesByRef()
	for _, ref := range matched.newRecipeRefs {
		out.recipes = append(out.recipes, &recipeOp{kind: "insert", recipe: recipesByRef[ref]})
	}
	replacedRecipes := map[string]bool{}
	resolved = 0
	for _, conflict := range matched.recipeConflicts {
		recipe := recipesByRef[conflict.ref]
		action, err := take(recipeChoices, conflict.ref, conflict.existingID, conflict.allowed)
		if err != nil {
			return nil, err
		}
		resolved++
		if action == "replace" && replacedRecipes[conflict.existingID] {
			report(conflict.ref, `"`+recipe.Name+`": another recipe in the package already replaces the same recipe — skipped`)
			action = "skip"
		}
		switch action {
		case "replace":
			replacedRecipes[conflict.existingID] = true
			out.recipes = append(out.recipes, &recipeOp{kind: "replace", recipe: recipe, id: conflict.existingID})
		case "keep_both":
			out.recipes = append(out.recipes, &recipeOp{kind: "insert", recipe: recipe, keptBoth: true})
		default:
			out.recipes = append(out.recipes, &recipeOp{kind: "skip", recipe: recipe, id: conflict.existingID})
		}
	}
	if resolved != len(recipeChoices) {
		return nil, api.Fail(409, stalePreview)
	}

	// A skipped food stands in for the incoming one inside imported recipes; when
	// its unit cannot express the quantity, a copy is imported instead.
	referenced := map[string]bool{}
	for _, op := range out.recipes {
		if op.kind == "skip" {
			continue
		}
		for _, ingredient := range op.recipe.Ingredients {
			referenced[ingredient.Food] = true
			i, ok := at[ingredient.Food]
			if !ok || out.foods[i].kind != "skip" || mapped[ingredient.Food] {
				continue
			}
			skipped := out.foods[i]
			if existing := byID[skipped.id]; existing != nil && nutrition.SameDimension(ingredient.ServingUnit, existing.ServingUnit) {
				continue
			}
			ref := skipped.food.Ref
			report(ref, `"`+skipped.food.Name+`": your existing food uses a different unit, so a copy was imported for "`+op.recipe.Name+`"`)
			var barcode *string
			if reasons[ref] == "name_brand" {
				barcode = matched.barcodes[ref]
			}
			set(&foodOp{kind: "insert", food: skipped.food, barcode: barcode, keptBoth: true})
		}
	}

	// Foods that only came along as ingredients are dropped with their recipes.
	for _, ref := range matched.newFoodRefs {
		if foodsByRef[ref].Role == "ingredient" && !referenced[ref] {
			out.foods[at[ref]] = nil
		}
	}
	out.foods = slices.DeleteFunc(out.foods, func(op *foodOp) bool { return op == nil })
	return out, nil
}
