package planner

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealplan"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func itemValues(item mealplan.ShoppingItem) *js.Object {
	return js.NewObject("name", item.Name, "key", item.Key, "amount", item.Amount, "unit", item.Unit,
		"count", item.Count, "category", item.Category, "fromPlan", item.FromPlan, "uses", item.Uses,
		"checked", item.Checked)
}

func newRow(userID string, item mealplan.ShoppingItem) *js.Object {
	row := js.NewObject("id", item.ID, "userId", userID)
	values := itemValues(item)
	for _, key := range values.Keys() {
		row.Set(key, values.Get(key))
	}
	return row
}

// Period is what BuildList rebuilds the list from.
type Period struct{ From, To, Today string }

// Changes counts what a rebuild did.
type Changes struct {
	Created int `json:"created"`
	Updated int `json:"updated"`
	Removed int `json:"removed"`
}

// BuildList is buildShoppingList: it rebuilds the shopping list of a user from
// what is planned in a period.
func BuildList(ctx context.Context, userID string, period Period) (Changes, error) {
	var done Changes
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		// Two rebuilds at once would both add the same items.
		if _, err := db.Exec(ctx, tx, db.F("select id from users where id = ? for no key update", userID)); err != nil {
			return err
		}
		input, err := rebuildInput(ctx, tx, userID, period)
		if err != nil {
			return err
		}
		changes := mealplan.RebuildShoppingList(input)

		now := clock.Now()
		if len(changes.Create) > 0 {
			rows := make([]*js.Object, len(changes.Create))
			for i, item := range changes.Create {
				rows[i] = newRow(userID, item)
				rows[i].Set("createdAt", now)
				rows[i].Set("updatedAt", now)
			}
			if _, err := db.Exec(ctx, tx, db.InsertInto(db.ShoppingItems, rows...)); err != nil {
				return err
			}
		}
		for _, item := range changes.Update {
			set := itemValues(item)
			set.Set("updatedAt", now)
			if _, err := db.Exec(ctx, tx, db.F("update shopping_items set ? where id = ? and user_id = ?",
				db.UpdateSet(db.ShoppingItems, set), item.ID, userID)); err != nil {
				return err
			}
		}
		if len(changes.Remove) > 0 {
			if _, err := db.Exec(ctx, tx, db.F("delete from shopping_items where user_id = ? and ?",
				userID, db.In(db.Raw("id"), changes.Remove))); err != nil {
				return err
			}
		}
		done = Changes{len(changes.Create), len(changes.Update), len(changes.Remove)}
		return nil
	})
	return done, err
}

func rebuildInput(ctx context.Context, tx db.Q, userID string, period Period) (mealplan.RebuildInput, error) {
	in := mealplan.RebuildInput{Today: period.Today}
	in.From, in.To = period.From, period.To

	meals, err := ListWithLeftovers(ctx, tx, userID, period.From, period.To)
	if err != nil {
		return in, err
	}
	var recipeIDs, foodIDs []string
	add := func(ids *[]string, id string) {
		if !slices.Contains(*ids, id) {
			*ids = append(*ids, id)
		}
	}
	for _, m := range meals {
		in.Meals = append(in.Meals, m.Plan())
		if m.RecipeID != nil {
			add(&recipeIDs, *m.RecipeID)
		}
		if m.FoodID != nil {
			add(&foodIDs, *m.FoodID)
		}
	}
	type recipeRow struct {
		ID            string  `db:"id"`
		Name          string  `db:"name"`
		TotalServings float64 `db:"total_servings"`
	}
	var recipes []recipeRow
	if len(recipeIDs) > 0 {
		recipes, err = db.All[recipeRow](ctx, tx, db.F("select id, name, total_servings from recipes where user_id = ? and ?",
			userID, db.In(db.Raw("id"), recipeIDs)))
		if err != nil {
			return in, err
		}
	}
	type ingredientRow struct {
		RecipeID    string  `db:"recipe_id"`
		FoodID      string  `db:"food_id"`
		Quantity    float64 `db:"quantity"`
		ServingUnit string  `db:"serving_unit"`
	}
	var ingredients []ingredientRow
	if len(recipes) > 0 {
		ids := make([]string, len(recipes))
		for i, r := range recipes {
			ids[i] = r.ID
		}
		ingredients, err = db.All[ingredientRow](ctx, tx, db.F(
			"select recipe_id, food_id, quantity, serving_unit from recipe_ingredients where ? order by sort_order asc",
			db.In(db.Raw("recipe_id"), ids)))
		if err != nil {
			return in, err
		}
	}
	for _, r := range recipes {
		recipe := mealplan.PlanRecipe{ID: r.ID, Name: r.Name, TotalServings: r.TotalServings}
		for _, i := range ingredients {
			if i.RecipeID == r.ID {
				recipe.Ingredients = append(recipe.Ingredients, mealplan.Ingredient{FoodID: i.FoodID, Quantity: i.Quantity, ServingUnit: i.ServingUnit})
			}
		}
		in.Recipes = append(in.Recipes, recipe)
	}
	for _, i := range ingredients {
		add(&foodIDs, i.FoodID)
	}
	if len(foodIDs) > 0 {
		rows, err := db.All[struct {
			ID          string   `db:"id"`
			Name        string   `db:"name"`
			Brand       *string  `db:"brand"`
			ServingSize float64  `db:"serving_size"`
			ServingUnit string   `db:"serving_unit"`
			Labels      []string `db:"labels"`
		}](ctx, tx, db.F("select id, name, brand, serving_size, serving_unit, ? as labels from foods where user_id = ? and ?",
			foods.LabelsExpr(), userID, db.In(db.Raw("id"), foodIDs)))
		if err != nil {
			return in, err
		}
		for _, f := range rows {
			in.Foods = append(in.Foods, mealplan.PlanFood(f))
		}
	}
	prefs, err := db.All[Pref](ctx, tx, db.F("select "+prefColumns+" from shopping_prefs where user_id = ?", userID))
	if err != nil {
		return in, err
	}
	in.Prefs = planPrefs(prefs)
	// A tick that arrives now waits, so it is not overwritten with what was read here.
	items, err := db.All[Item](ctx, tx, db.F(
		"select "+itemColumns+" from shopping_items where user_id = ? order by created_at asc, id asc for update", userID))
	if err != nil {
		return in, err
	}
	for _, i := range items {
		item := mealplan.ShoppingItem{ID: i.ID, Name: i.Name, Key: i.Key, Amount: i.Amount, Unit: i.Unit,
			Count: i.Count, Category: i.Category, FromPlan: i.FromPlan, Checked: i.Checked}
		if err := zod.Decode(i.Uses, &item.Uses); err != nil {
			return in, err
		}
		in.Items = append(in.Items, item)
	}
	// At most one new item per food a meal needs.
	in.IDs = make([]string, len(meals)+len(ingredients)+len(items))
	for i := range in.IDs {
		in.IDs[i] = auth.NewUUID()
	}
	return in, nil
}

func planPrefs(prefs []Pref) []mealplan.ShoppingPref {
	out := make([]mealplan.ShoppingPref, len(prefs))
	for i, p := range prefs {
		out[i] = mealplan.ShoppingPref(p)
	}
	return out
}

// AddItems is addShoppingItems: it adds items the user names in free text, like
// the add field of the list.
func AddItems(ctx context.Context, userID string, texts any) ([]mealplan.ShoppingItem, error) {
	data, invalid := zod.ParseInto[struct {
		Items []string `json:"items"`
	}]("textsSchema", js.NewObject("items", texts))
	if invalid != nil {
		return nil, invalid
	}
	list, err := ShoppingList(ctx, userID)
	if err != nil {
		return nil, err
	}
	prefs := planPrefs(list.Prefs)
	var items []mealplan.ShoppingItem
	for _, t := range data.Items {
		if item, ok := mealplan.OwnShoppingItem(t, auth.NewUUID(), prefs); ok {
			items = append(items, item)
		}
	}
	// A quantity or a name can be more than an item holds.
	parsed := make([]any, len(items))
	for i, item := range items {
		if parsed[i], err = js.Parse(js.Stringify(item)); err != nil {
			return nil, err
		}
	}
	if _, invalid := zod.Parse("shoppingItemsSchema", parsed); invalid != nil {
		return nil, invalid
	}
	rows := make([]*js.Object, len(items))
	for i, item := range items {
		rows[i] = newRow(userID, item)
	}
	if _, err := db.Exec(ctx, app.DB(), db.InsertInto(db.ShoppingItems, rows...)); err != nil {
		return nil, err
	}
	return items, nil
}

// EditItem is editShoppingItem: it changes an item and, as the apps do,
// remembers a new department (and the new name of an item from the plan) so the
// next rebuild keeps it.
func EditItem(ctx context.Context, userID, id string, patch *js.Object) (*Item, error) {
	item, err := UpdateItem(ctx, userID, id, patch, nil)
	if err != nil || item == nil {
		return nil, err
	}
	pref := js.NewObject("key", "name:"+item.Key)
	remember := false
	for _, key := range []string{"name", "category"} {
		if key == "name" && !item.FromPlan {
			continue
		}
		if s, ok := patch.Get(key).(string); ok {
			pref.Set(key, js.Trim(s))
			remember = remember || js.Trim(s) != ""
		}
	}
	if remember {
		if _, err := SetPref(ctx, userID, pref, nil); err != nil {
			return nil, err
		}
	}
	return item, nil
}
