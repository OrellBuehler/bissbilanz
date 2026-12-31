package mcp

import (
	"context"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/supplements"
)

func init() {
	Register(
		Tool{"get_supplement_status", getSupplementStatus},
		Tool{"log_supplement", logSupplement},
		Tool{"create_supplement", createSupplement},
		Tool{"list_supplements", listSupplements},
		Tool{"update_supplement", updateSupplement},
		Tool{"delete_supplement", deleteSupplement},
		Tool{"unlog_supplement", unlogSupplement},
		Tool{"get_supplement_history", getSupplementHistory},
	)
}

func ingredientViews(s supplements.Supplement) []any {
	views := make([]any, len(s.Ingredients))
	for i, ingredient := range s.Ingredients {
		views[i] = js.NewObject("foodId", ingredient.FoodID, "name", ingredient.Food.Name, "servings", ingredient.Servings)
	}
	return views
}

func getSupplementStatus(ctx context.Context, userID string, args any) (any, error) {
	date, err := argDay(ctx, userID, args.(*js.Object), "date")
	if err != nil {
		return nil, wrap("get supplement status", err)
	}
	items, err := supplements.Checklist(ctx, userID, date)
	if err != nil {
		return nil, wrap("get supplement status", err)
	}
	checklist := make([]any, len(items))
	taken := 0
	for i, item := range items {
		if item.Taken {
			taken++
		}
		checklist[i] = js.NewObject("id", item.Supplement.ID, "name", item.Supplement.Name,
			"scheduleRule", item.Supplement.ScheduleRule, "ingredients", ingredientViews(item.Supplement),
			"taken", item.Taken, "takenAt", item.TakenAt)
	}
	return js.NewObject("date", date, "total", float64(len(items)), "taken", float64(taken),
		"pending", float64(len(items)-taken), "supplements", checklist), nil
}

// notLogged is a refusal of log_supplement: success first, then the reason.
func notLogged(reason *js.Object) *js.Object { return js.NewObject("success", false).Assign(reason) }

func logSupplement(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	date, err := argDay(ctx, userID, a, "date")
	if err != nil {
		return nil, wrap("log supplement", err)
	}
	id, _ := a.Get("supplementId").(string)
	if name, _ := a.Get("name").(string); id == "" && name != "" {
		all, err := supplements.List(ctx, userID, true)
		if err != nil {
			return nil, wrap("log supplement", err)
		}
		at := slices.IndexFunc(all, func(s supplements.Supplement) bool {
			return strings.Contains(js.ToLower(s.Name), js.ToLower(name))
		})
		if at < 0 {
			return notLogged(js.NewObject("error", `No supplement found matching "`+name+`"`)), nil
		}
		id = all[at].ID
	}
	if id == "" {
		return notLogged(js.NewObject("error", "Provide either name or supplementId")), nil
	}

	supplement, err := supplements.Get(ctx, userID, id)
	if err != nil {
		return nil, wrap("log supplement", err)
	}
	if supplement == nil {
		return notLogged(js.NewObject("error", "Supplement not found")), nil
	}
	if _, err := supplements.Log(ctx, userID, id, date); err != nil {
		return notLogged(resultError(ctx, err)), nil
	}

	items, err := supplements.Checklist(ctx, userID, date)
	if err != nil {
		return nil, wrap("log supplement", err)
	}
	taken := 0
	for _, item := range items {
		if item.Taken {
			taken++
		}
	}
	return js.NewObject("success", true,
		"logged", js.NewObject("name", supplement.Name, "ingredients", ingredientViews(*supplement), "date", date),
		"status", js.NewObject("total", float64(len(items)), "taken", float64(taken), "pending", float64(len(items)-taken))), nil
}

// withNutritionDefaults is normalizeSupplementIngredients: a backing food needs
// only a name, the macros and the serving of a food are filled in.
func withNutritionDefaults(ingredients any) any {
	list, ok := ingredients.([]any)
	if !ok {
		return ingredients
	}
	out := make([]any, len(list))
	for i, item := range list {
		out[i] = item
		ingredient, ok := item.(*js.Object)
		if !ok {
			continue
		}
		if food, ok := ingredient.Get("food").(*js.Object); ok {
			filled := js.NewObject("servingSize", 1.0, "servingUnit", "g", "calories", 0.0, "protein", 0.0,
				"carbs", 0.0, "fat", 0.0, "fiber", 0.0).Assign(food)
			out[i] = ingredient.Clone().Set("food", filled)
		}
	}
	return out
}

func createSupplement(ctx context.Context, userID string, args any) (any, error) {
	input := args.(*js.Object).Clone()
	input.Set("ingredients", withNutritionDefaults(input.Get("ingredients")))
	created, err := supplements.Create(ctx, userID, input, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "supplementId", created.ID), nil
}

func listSupplements(ctx context.Context, userID string, args any) (any, error) {
	activeOnly, ok := args.(*js.Object).Get("activeOnly").(bool)
	list, err := supplements.List(ctx, userID, activeOnly || !ok)
	if err != nil {
		return nil, wrap("list supplements", err)
	}
	return js.NewObject("supplements", list), nil
}

func updateSupplement(ctx context.Context, userID string, args any) (any, error) {
	id, rest := idAndPatch(args, "supplementId")
	if v := rest.Get("ingredients"); !js.IsUndefined(v) {
		rest.Set("ingredients", withNutritionDefaults(v))
	}
	updated, err := supplements.Update(ctx, userID, id, rest, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if updated == nil {
		return js.NewObject("error", "Supplement not found"), nil
	}
	return js.NewObject("success", true, "supplementId", id), nil
}

func deleteSupplement(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("supplementId").(string)
	if err := supplements.Delete(ctx, userID, id); err != nil {
		return nil, wrap("delete supplement", err)
	}
	return js.NewObject("success", true), nil
}

func unlogSupplement(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	date, err := argDay(ctx, userID, a, "date")
	if err != nil {
		return nil, wrap("unlog supplement", err)
	}
	id, _ := a.Get("supplementId").(string)
	if err := supplements.Unlog(ctx, userID, id, date); err != nil {
		return nil, wrap("unlog supplement", err)
	}
	return js.NewObject("success", true), nil
}

func getSupplementHistory(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	from, _ := a.Get("from").(string)
	to, _ := a.Get("to").(string)
	if refused := guardDateRange(from, to); refused != nil {
		return refused, nil
	}
	history, err := supplements.LogsForRange(ctx, userID, from, to)
	if err != nil {
		return nil, wrap("get supplement history", err)
	}
	return js.NewObject("history", history), nil
}
