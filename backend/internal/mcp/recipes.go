package mcp

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

func init() {
	Register(
		Tool{"create_recipe", createRecipe},
		Tool{"list_recipes", listRecipes},
		Tool{"get_recipe", getRecipe},
		Tool{"update_recipe", updateRecipe},
		Tool{"delete_recipe", deleteRecipe},
		Tool{"get_recipe_usage", getRecipeUsage},
	)
}

const (
	maxRecipeIngredients  = 100
	maxStepImageDownloads = 20
	stepImageConcurrency  = 4
)

var externalImageLink = regexp.MustCompile(`^[hH][tT][tT][pP][sS]?://`)

// stepLink is the imageUrl of a step when it is an external link.
func stepLink(step any) (string, bool) {
	o, _ := step.(*js.Object)
	if o == nil {
		return "", false
	}
	url, ok := o.Get("imageUrl").(string)
	return url, ok && externalImageLink.MatchString(url)
}

// importStepImages downloads the external step images of a payload and stores
// each like an upload. A link that fails is an error for the whole call. Links
// in keep stay as they are. The files made are returned, to be dropped when the
// write fails.
func importStepImages(ctx context.Context, userID string, payload *js.Object, keep map[string]bool) (*js.Object, []string, error) {
	steps, ok := payload.Get("steps").([]any)
	if !ok {
		return payload, nil, nil
	}
	links := []string{}
	for _, step := range steps {
		if url, ok := stepLink(step); ok && !keep[url] && !slices.Contains(links, url) {
			links = append(links, url)
		}
	}
	if len(links) == 0 {
		return payload, nil, nil
	}
	if len(links) > maxStepImageDownloads {
		return nil, nil, Fail("Too many step images to download in one call (" + strconv.Itoa(len(links)) +
			", max " + strconv.Itoa(maxStepImageDownloads) + ")")
	}

	type failure struct {
		url string
		err error
	}
	var mu sync.Mutex
	stored := map[string]string{}
	var imported []string
	var failures []failure
	for batch := range slices.Chunk(links, stepImageConcurrency) {
		var wait sync.WaitGroup
		for _, url := range batch {
			// Before any download of the batch can fail.
			if err := images.CheckImageURL(url); err != nil {
				mu.Lock()
				failures = append(failures, failure{url, err})
				mu.Unlock()
				continue
			}
			wait.Go(func() {
				var name string
				err := report.Guard(ctx, "recipe-step-image", func() (err error) {
					name, err = images.ImportImageFromURL(ctx, url, userID,
						images.Options{MaxDim: images.RecipeStepMaxDim, Inside: true})
					return err
				})
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					failures = append(failures, failure{url, err})
					return
				}
				stored[url] = name
				imported = append(imported, name)
			})
		}
		wait.Wait()
		if len(failures) > 0 {
			break
		}
	}
	if len(failures) > 0 {
		images.DiscardImportedImages(ctx, imported, userID)
		url, err := failures[0].url, failures[0].err
		if report.IsPanic(err) {
			return nil, nil, err
		}
		step := slices.IndexFunc(steps, func(s any) bool {
			o, _ := s.(*js.Object)
			return o != nil && o.Get("imageUrl") == url
		}) + 1
		return nil, nil, Fail("Step " + strconv.Itoa(step) + " image could not be imported from " + url + ": " + err.Error())
	}

	replaced := make([]any, len(steps))
	for i, step := range steps {
		replaced[i] = step
		if url, ok := stepLink(step); ok && stored[url] != "" {
			replaced[i] = step.(*js.Object).Clone().Set("imageUrl", stored[url])
		}
	}
	return payload.Clone().Set("steps", replaced), imported, nil
}

// withIncludedRecipes folds the ingredients of includeRecipes into the payload,
// after those base gives.
func withIncludedRecipes(ctx context.Context, userID string, payload *js.Object, base func() ([]any, error)) (*js.Object, error) {
	rest := payload.Clone()
	includes, _ := rest.Get("includeRecipes").([]any)
	rest.Delete("includeRecipes")
	if len(includes) == 0 {
		return rest, nil
	}
	list := make([]foods.IncludedRecipe, len(includes))
	for i, include := range includes {
		o := include.(*js.Object)
		list[i].RecipeID, _ = o.Get("recipeId").(string)
		if v, ok := o.Get("servings").(float64); ok {
			list[i].Servings = &v
		}
		if v, ok := o.Get("grams").(float64); ok {
			list[i].Grams = &v
		}
	}
	expanded, err := foods.ExpandIncludedRecipes(ctx, userID, list)
	if err != nil {
		return nil, err
	}
	ingredients, err := base()
	if err != nil {
		return nil, err
	}
	for _, in := range expanded {
		ingredients = append(ingredients, ingredientObject(in.FoodID, in.Quantity, in.ServingUnit))
	}
	if len(ingredients) > maxRecipeIngredients {
		return nil, Fail("A recipe can have at most " + strconv.Itoa(maxRecipeIngredients) +
			" ingredients; the combined list has " + strconv.Itoa(len(ingredients)))
	}
	return rest.Set("ingredients", ingredients), nil
}

func ingredientObject(foodID string, quantity float64, unit string) *js.Object {
	return js.NewObject("foodId", foodID, "quantity", quantity, "servingUnit", unit)
}

func createRecipe(ctx context.Context, userID string, args any) (any, error) {
	raw := args.(*js.Object)
	payload, err := withIncludedRecipes(ctx, userID, raw, func() ([]any, error) {
		own, _ := raw.Get("ingredients").([]any)
		return slices.Clone(own), nil
	})
	if err != nil {
		return nil, wrap("create recipe", err)
	}
	if ingredients, _ := payload.Get("ingredients").([]any); len(ingredients) == 0 {
		return js.NewObject("error", "A recipe needs at least one ingredient (ingredients or includeRecipes)"), nil
	}
	prepared, imported, err := importStepImages(ctx, userID, payload, nil)
	if err != nil {
		return nil, wrap("create recipe", err)
	}
	recipe, err := foods.CreateRecipe(ctx, userID, prepared, nil)
	if err != nil {
		images.DiscardImportedImages(ctx, imported, userID)
		return resultError(ctx, err), nil
	}
	return js.NewObject("recipeId", recipe.ID, "success", true, "recipe", recipe), nil
}

func listRecipes(ctx context.Context, userID string, args any) (any, error) {
	query, _ := args.(*js.Object).Get("query").(string)
	list, err := foods.ListRecipes(ctx, userID, foods.ListRecipesOptions{Query: query})
	if err != nil {
		return nil, wrap("list recipes", err)
	}
	return js.NewObject("recipes", list.Items), nil
}

func getRecipe(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("recipeId").(string)
	recipe, err := foods.GetRecipe(ctx, userID, id)
	if err != nil {
		return nil, wrap("get recipe", err)
	}
	if recipe == nil {
		return js.NewObject("error", "Recipe not found"), nil
	}
	return recipe, nil
}

func updateRecipe(ctx context.Context, userID string, args any) (any, error) {
	input := args.(*js.Object).Clone()
	id, _ := input.Get("recipeId").(string)
	input.Delete("recipeId")
	rest, err := withIncludedRecipes(ctx, userID, input, func() ([]any, error) {
		if own, ok := input.Get("ingredients").([]any); ok {
			return slices.Clone(own), nil
		}
		current, err := foods.GetRecipe(ctx, userID, id)
		if err != nil {
			return nil, err
		}
		if current == nil {
			return nil, Fail("Recipe not found")
		}
		out := make([]any, len(current.Ingredients))
		for i, in := range current.Ingredients {
			out[i] = ingredientObject(in.FoodID, in.Quantity, in.ServingUnit)
		}
		return out, nil
	})
	if err != nil {
		return nil, wrap("update recipe", err)
	}
	var imported []string
	steps, _ := rest.Get("steps").([]any)
	if slices.ContainsFunc(steps, func(s any) bool { _, ok := stepLink(s); return ok }) {
		current, err := foods.GetRecipe(ctx, userID, id)
		if err != nil {
			return nil, wrap("update recipe", err)
		}
		if current == nil {
			return js.NewObject("error", "Recipe not found"), nil
		}
		keep := map[string]bool{}
		for _, step := range current.Steps {
			if step.ImageURL != nil && *step.ImageURL != "" {
				keep[*step.ImageURL] = true
			}
		}
		if rest, imported, err = importStepImages(ctx, userID, rest, keep); err != nil {
			return nil, wrap("update recipe", err)
		}
	}
	updated, err := foods.UpdateRecipe(ctx, userID, id, rest, nil)
	if err != nil {
		images.DiscardImportedImages(ctx, imported, userID)
		return resultError(ctx, err), nil
	}
	if updated == nil {
		images.DiscardImportedImages(ctx, imported, userID)
		return js.NewObject("error", "Recipe not found"), nil
	}
	return js.NewObject("success", true, "recipeId", id), nil
}

func deleteRecipe(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("recipeId").(string)
	force, _ := a.Get("force").(bool)
	result, err := foods.DeleteRecipe(ctx, userID, id, force)
	if err != nil {
		return nil, wrap("delete recipe", err)
	}
	if result.Blocked {
		return js.NewObject("blocked", true, "entryCount", result.EntryCount,
			"hint", "Use force=true to delete with all entries"), nil
	}
	return js.NewObject("success", true), nil
}

func getRecipeUsage(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("recipeId").(string)
	usage, err := foods.RecipeUsage(ctx, userID, id)
	if err != nil {
		return nil, wrap("get recipe usage", err)
	}
	if usage == nil {
		return js.NewObject("error", "Recipe not found"), nil
	}
	return js.NewObject("totalEntries", usage.TotalEntries,
		"entries", firstN(usage.Entries, argNumber(a, "limit", usageEntries))), nil
}
