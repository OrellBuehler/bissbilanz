package mcp

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealplan"
	"github.com/OrellBuehler/bissbilanz/backend/internal/planner"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func init() {
	Register(
		Tool{"get_meal_plan", getMealPlan},
		Tool{"plan_meals", planMeals},
		Tool{"update_planned_meal", updatePlannedMeal},
		Tool{"delete_planned_meal", deletePlannedMeal},
		Tool{"get_shopping_list", getShoppingList},
		Tool{"create_shopping_list", createShoppingList},
		Tool{"add_shopping_items", addShoppingItems},
		Tool{"update_shopping_item", updateShoppingItem},
		Tool{"delete_shopping_item", deleteShoppingItem},
	)
}

// totalOf is a macro of all servings of a planned meal, nil while unknown.
func totalOf(perServing *float64, servings float64) any {
	if perServing == nil {
		return nil
	}
	return js.Round(*perServing*servings*10) / 10
}

func mealView(meal planner.Meal) *js.Object {
	return js.NewObject("id", meal.ID, "date", meal.Date, "mealType", meal.MealType, "name", meal.Name,
		"foodId", meal.FoodID, "recipeId", meal.RecipeID, "servings", meal.Servings, "people", meal.People,
		"cookedServings", meal.CookedServings, "leftoverOfId", meal.LeftoverOfID,
		"kcal", totalOf(meal.Calories, meal.Servings), "protein", totalOf(meal.Protein, meal.Servings),
		"logged", meal.Logged)
}

func mealViews(meals []planner.Meal) []any {
	views := make([]any, len(meals))
	for i, meal := range meals {
		views[i] = mealView(meal)
	}
	return views
}

// weekStartOf is weekStart of a text no schema has checked: one that is no date
// throws.
func weekStartOf(date string) (string, error) {
	if _, ok := dates.Parse(date); !ok {
		return "", errors.New("Invalid time value")
	}
	return mealplan.WeekStart(date), nil
}

// refusedPeriod is the answer for a period mealPlanRangeSchema rejects, or nil.
func refusedPeriod(ctx context.Context, from, to string) *js.Object {
	if _, invalid := zod.Parse("mealPlanRangeSchema", js.NewObject("from", from, "to", to)); invalid != nil {
		return resultError(ctx, invalid)
	}
	return nil
}

func getMealPlan(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	from, hasFrom := a.Get("from").(string)
	to, hasTo := a.Get("to").(string)
	anchor := from
	if !hasFrom {
		anchor = to
		if !hasTo {
			today, err := todayForUser(ctx, userID)
			if err != nil {
				return nil, wrap("get meal plan", err)
			}
			anchor = today
		}
	}
	var err error
	if !hasFrom {
		if from, err = weekStartOf(anchor); err != nil {
			return nil, wrap("get meal plan", err)
		}
	}
	if !hasTo {
		start, err := weekStartOf(from)
		if err != nil {
			return nil, wrap("get meal plan", err)
		}
		to = dates.Shift(start, 6)
	}
	if refused := refusedPeriod(ctx, from, to); refused != nil {
		return refused, nil
	}
	// Whole weeks, so a week average is not one of the days asked for only.
	first := mealplan.WeekStart(from)
	meals, err := planner.List(ctx, userID, first, dates.Shift(mealplan.WeekStart(to), 6))
	if err != nil {
		return nil, wrap("get meal plan", err)
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, wrap("get meal plan", err)
	}

	plan := make([]mealplan.PlannedMeal, len(meals))
	asked := []any{}
	for i, meal := range meals {
		plan[i] = meal.Plan()
		if meal.Date >= from && meal.Date <= to {
			asked = append(asked, mealView(meal))
		}
	}
	days, weeks := []any{}, []any{}
	for start := first; start <= to; start = dates.Shift(start, 7) {
		week := mealplan.Week(plan, start)
		for _, day := range week.Days {
			if day.Date >= from && day.Date <= to && day.Meals > 0 {
				days = append(days, day)
			}
		}
		weeks = append(weeks, js.NewObject("start", week.Start, "plannedDays", week.PlannedDays, "average", week.Average))
	}
	var calorieGoal *float64
	if stored != nil {
		calorieGoal = &stored.CalorieGoal
	}
	return js.NewObject("from", from, "to", to, "calorieGoal", calorieGoal, "meals", asked, "days", days, "weeks", weeks), nil
}

func planMeals(ctx context.Context, userID string, args any) (any, error) {
	meals, err := planner.PlanMeals(ctx, userID, args.(*js.Object).Get("meals"))
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "meals", mealViews(meals)), nil
}

func updatePlannedMeal(ctx context.Context, userID string, args any) (any, error) {
	id, patch := idAndPatch(args, "id")
	if !hasFields(patch) {
		return nothingToChange(), nil
	}
	if cook, _ := patch.Get("leftoverOfId").(string); cook != "" {
		refused := js.NewObject("error", "leftoverOfId must be another planned meal of the user")
		if cook == id {
			return refused, nil
		}
		found, err := planner.Get(ctx, userID, cook)
		if err != nil {
			return nil, wrap("update planned meal", err)
		}
		if found == nil {
			return refused, nil
		}
	}
	meal, err := planner.Update(ctx, userID, id, patch, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if meal == nil {
		return js.NewObject("error", "Planned meal not found"), nil
	}
	return js.NewObject("success", true, "meal", mealView(*meal)), nil
}

func deletePlannedMeal(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("id").(string)
	deleted, err := planner.Delete(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete planned meal", err)
	}
	if !deleted {
		return js.NewObject("error", "Planned meal not found"), nil
	}
	return js.NewObject("success", true), nil
}

// shoppingView is the list as readShoppingList serializes it.
func shoppingView(ctx context.Context, userID string) (*js.Object, error) {
	list, err := planner.ShoppingList(ctx, userID)
	if err != nil {
		return nil, err
	}
	items := make([]mealplan.ShoppingItem, len(list.Items))
	ticked := 0
	for i, item := range list.Items {
		items[i] = mealplan.ShoppingItem{ID: item.ID, Name: item.Name, Amount: item.Amount, Unit: item.Unit,
			Count: item.Count, Category: item.Category, Checked: item.Checked}
		if err := zod.Decode(item.Uses, &items[i].Uses); err != nil {
			return nil, err
		}
		if item.Checked {
			ticked++
		}
	}
	departments := []any{}
	for _, group := range mealplan.GroupShoppingItems(items) {
		views := make([]any, len(group.Items))
		for i, item := range group.Items {
			usedFor := []string{}
			for _, use := range item.Uses {
				name := use.Date + " " + use.MealType
				if use.Name != nil {
					name = *use.Name
				}
				usedFor = append(usedFor, name)
			}
			views[i] = js.NewObject("id", item.ID, "name", item.Name, "amount", item.Amount, "unit", item.Unit,
				"count", item.Count, "checked", item.Checked, "usedFor", dedupe(usedFor))
		}
		departments = append(departments, js.NewObject("category", group.Category, "items", views))
	}
	return js.NewObject("open", float64(len(items)-ticked), "ticked", float64(ticked), "departments", departments), nil
}

func getShoppingList(ctx context.Context, userID string, _ any) (any, error) {
	view, err := shoppingView(ctx, userID)
	if err != nil {
		return nil, wrap("get shopping list", err)
	}
	return view, nil
}

func createShoppingList(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	today, err := todayForUser(ctx, userID)
	if err != nil {
		return nil, wrap("create shopping list", err)
	}
	from, ok := a.Get("from").(string)
	if !ok {
		from = today
	}
	to, ok := a.Get("to").(string)
	if !ok {
		start, err := weekStartOf(from)
		if err != nil {
			return nil, wrap("create shopping list", err)
		}
		to = dates.Shift(start, 6)
	}
	if refused := refusedPeriod(ctx, from, to); refused != nil {
		return refused, nil
	}
	changes, err := planner.BuildList(ctx, userID, planner.Period{From: from, To: to, Today: today})
	if err != nil {
		return nil, wrap("create shopping list", err)
	}
	view, err := shoppingView(ctx, userID)
	if err != nil {
		return nil, wrap("create shopping list", err)
	}
	return js.NewObject("from", from, "to", to,
		"created", changes.Created, "updated", changes.Updated, "removed", changes.Removed).Assign(view), nil
}

func addShoppingItems(ctx context.Context, userID string, args any) (any, error) {
	items, err := planner.AddItems(ctx, userID, args.(*js.Object).Get("items"))
	if err != nil {
		return resultError(ctx, err), nil
	}
	views := make([]any, len(items))
	for i, item := range items {
		views[i] = js.NewObject("id", item.ID, "name", item.Name, "amount", item.Amount, "unit", item.Unit,
			"count", item.Count, "category", item.Category)
	}
	return js.NewObject("success", true, "items", views), nil
}

func updateShoppingItem(ctx context.Context, userID string, args any) (any, error) {
	id, patch := idAndPatch(args, "id")
	if !hasFields(patch) {
		return nothingToChange(), nil
	}
	item, err := planner.EditItem(ctx, userID, id, patch)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if item == nil {
		return js.NewObject("error", "Shopping list item not found"), nil
	}
	return js.NewObject("success", true, "item", item), nil
}

func deleteShoppingItem(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("id").(string)
	deleted, err := planner.DeleteItem(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete shopping item", err)
	}
	if !deleted {
		return js.NewObject("error", "Shopping list item not found"), nil
	}
	return js.NewObject("success", true), nil
}
