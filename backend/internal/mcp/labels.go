package mcp

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func init() {
	Register(
		Tool{"list_unlabeled_foods", listUnlabeledFoods},
		Tool{"set_food_labels", setLabels(foods.FoodSubject, "foodId", "Food not found", "set food labels")},
		Tool{"set_food_labels_batch", setLabelsBatch(foods.FoodSubject, "foodId", "set food labels batch")},
		Tool{"list_unlabeled_recipes", listUnlabeledRecipes},
		Tool{"set_recipe_labels", setLabels(foods.RecipeSubject, "recipeId", "Recipe not found", "set recipe labels")},
		Tool{"set_recipe_labels_batch", setLabelsBatch(foods.RecipeSubject, "recipeId", "set recipe labels batch")},
		Tool{"list_labels", listLabels},
	)
}

const (
	unlabeledLimit    = 50
	ingredientsLength = 200
)

// unlabeled are the filters of the list_unlabeled tools.
func unlabeled(args any) (minLabels, limit, offset float64) {
	a := args.(*js.Object)
	return argNumber(a, "minLabels", 1), argNumber(a, "limit", unlabeledLimit), argNumber(a, "offset", 0)
}

// listUnlabeledFoods gives a labeller, who cannot see the food, its name, brand
// and the start of its ingredients.
func listUnlabeledFoods(ctx context.Context, userID string, args any) (any, error) {
	minLabels, limit, offset := unlabeled(args)
	list, err := foods.List(ctx, userID, foods.ListOptions{MinLabels: &minLabels, Limit: &limit, Offset: offset})
	if err != nil {
		return nil, wrap("list unlabeled foods", err)
	}
	out := make([]any, len(list.Items))
	for i, food := range list.Items {
		var ingredients any
		if food.IngredientsText != nil {
			ingredients = js.Slice(*food.IngredientsText, 0, ingredientsLength)
		}
		out[i] = js.NewObject("id", food.ID, "name", food.Name, "brand", food.Brand,
			"ingredientsText", ingredients, "labels", food.Labels)
	}
	return js.NewObject("total", list.Total, "foods", out), nil
}

// labelsOf are the labels of a parsed item.
func labelsOf(item *js.Object) []string {
	raw, _ := item.Get("labels").([]any)
	out := make([]string, len(raw))
	for i, label := range raw {
		out[i], _ = label.(string)
	}
	return out
}

// setLabels writes as 'llm', whatever the client says, so it never replaces the
// user's own labels.
func setLabels(subject foods.LabelSubject, key, missing, op string) Call {
	return func(ctx context.Context, userID string, args any) (any, error) {
		a := args.(*js.Object)
		id, _ := a.Get(key).(string)
		result, err := foods.SetLabels(ctx, subject, userID, id, labelsOf(a), "llm", foods.LabelOptions{})
		if err != nil {
			return nil, wrap(op, err)
		}
		if result.Status != foods.LabelsOK {
			return js.NewObject("error", missing), nil
		}
		return js.NewObject("success", true, key, id, "labels", result.Labels, "dropped", result.Dropped), nil
	}
}

// setLabelsBatch extends by default, so a second sweep never shrinks a set.
func setLabelsBatch(subject foods.LabelSubject, key, op string) Call {
	return func(ctx context.Context, userID string, args any) (any, error) {
		a := args.(*js.Object)
		raw, _ := a.Get("items").([]any)
		items := make([]foods.LabelItem, len(raw))
		for i, entry := range raw {
			item := entry.(*js.Object)
			items[i].ID, _ = item.Get(key).(string)
			items[i].Labels = labelsOf(item)
		}
		mode, ok := a.Get("mode").(string)
		if !ok {
			mode = foods.ModeExtend
		}
		results, err := foods.SetLabelsBatch(ctx, subject, userID, items, "llm", foods.LabelOptions{Mode: mode})
		if err != nil {
			return nil, wrap(op, err)
		}
		labeled := 0
		out := make([]*js.Object, len(results))
		for i, result := range results {
			out[i] = result.Object(subject)
			if result.OK {
				labeled++
			}
		}
		return js.NewObject("results", out, "labeled", labeled), nil
	}
}

// listUnlabeledRecipes gives a labeller the recipe's name and what goes into it.
func listUnlabeledRecipes(ctx context.Context, userID string, args any) (any, error) {
	minLabels, limit, offset := unlabeled(args)
	list, err := foods.ListRecipes(ctx, userID, foods.ListRecipesOptions{MinLabels: &minLabels, Limit: &limit, Offset: offset})
	if err != nil {
		return nil, wrap("list unlabeled recipes", err)
	}
	ids := make([]string, len(list.Items))
	for i, recipe := range list.Items {
		ids[i] = recipe.ID
	}
	ingredients, err := foods.RecipeIngredientNames(ctx, userID, ids)
	if err != nil {
		return nil, wrap("list unlabeled recipes", err)
	}
	out := make([]any, len(list.Items))
	for i, recipe := range list.Items {
		names := ingredients[recipe.ID]
		if names == nil {
			names = []string{}
		}
		out[i] = js.NewObject("id", recipe.ID, "name", recipe.Name, "ingredients", names,
			"imageUrl", recipe.ImageURL, "labels", recipe.Labels)
	}
	return js.NewObject("total", list.Total, "recipes", out), nil
}

func listLabels(ctx context.Context, userID string, _ any) (any, error) {
	stats, err := foods.ListLabelStats(ctx, userID, "")
	if err != nil {
		return nil, wrap("list labels", err)
	}
	return js.NewObject("total", len(stats), "labels", stats), nil
}
