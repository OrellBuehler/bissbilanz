// Package planner is the meal plan and the shopping list as they are stored.
package planner

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealplan"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Meal is PlannedMealView.
type Meal struct {
	ID             string    `json:"id" db:"id"`
	Date           string    `json:"date" db:"date"`
	MealType       string    `json:"mealType" db:"meal_type"`
	FoodID         *string   `json:"foodId" db:"food_id"`
	RecipeID       *string   `json:"recipeId" db:"recipe_id"`
	Servings       float64   `json:"servings" db:"servings"`
	People         float64   `json:"people" db:"people"`
	CookedServings *float64  `json:"cookedServings" db:"cooked_servings"`
	LeftoverOfID   *string   `json:"leftoverOfId" db:"leftover_of_id"`
	QuickName      *string   `json:"quickName" db:"quick_name"`
	QuickCalories  *float64  `json:"quickCalories" db:"quick_calories"`
	QuickProtein   *float64  `json:"quickProtein" db:"quick_protein"`
	QuickCarbs     *float64  `json:"quickCarbs" db:"quick_carbs"`
	QuickFat       *float64  `json:"quickFat" db:"quick_fat"`
	QuickFiber     *float64  `json:"quickFiber" db:"quick_fiber"`
	Name           string    `json:"name" db:"name"`
	Brand          *string   `json:"brand" db:"brand"`
	Calories       *float64  `json:"calories" db:"calories"`
	Protein        *float64  `json:"protein" db:"protein"`
	Carbs          *float64  `json:"carbs" db:"carbs"`
	Fat            *float64  `json:"fat" db:"fat"`
	Fiber          *float64  `json:"fiber" db:"fiber"`
	ServingSize    *float64  `json:"servingSize" db:"serving_size"`
	ServingUnit    *string   `json:"servingUnit" db:"serving_unit"`
	RecipeServings *float64  `json:"recipeServings" db:"total_servings"`
	ImageURL       *string   `json:"imageUrl" db:"image_url"`
	Rating         *float64  `json:"rating" db:"rating"`
	Logged         bool      `json:"logged" db:"logged"`
	CreatedAt      time.Time `json:"createdAt" db:"created_at"`
	UpdatedAt      time.Time `json:"updatedAt" db:"updated_at"`
}

// Plan is the meal as the rules of mealplan read it.
func (m Meal) Plan() mealplan.PlannedMeal {
	return mealplan.PlannedMeal{
		ID: m.ID, Date: m.Date, MealType: m.MealType, FoodID: m.FoodID, RecipeID: m.RecipeID,
		Servings: m.Servings, People: m.People, CookedServings: m.CookedServings, LeftoverOfID: m.LeftoverOfID,
		QuickName: m.QuickName, QuickCalories: m.QuickCalories, QuickProtein: m.QuickProtein,
		QuickCarbs: m.QuickCarbs, QuickFat: m.QuickFat, QuickFiber: m.QuickFiber, Name: m.Name,
		Calories: m.Calories, Protein: m.Protein, Carbs: m.Carbs, Fat: m.Fat, Fiber: m.Fiber, Logged: m.Logged,
	}
}

var macros = []string{"calories", "protein", "carbs", "fat", "fiber"}

func selectMeals(ctx context.Context, q db.Q, userID string, where db.Frag) ([]Meal, error) {
	nutrients := ""
	for _, name := range macros {
		nutrients += `,
			CASE WHEN planned_meals.quick_name IS NOT NULL THEN planned_meals.quick_` + name + `
				ELSE COALESCE(foods.` + name + `, recipe_macros.rm_` + name + `) END as ` + name
	}
	rows, err := db.All[Meal](ctx, q, db.F(`? select planned_meals.id, planned_meals.date, planned_meals.meal_type,
			planned_meals.food_id, planned_meals.recipe_id, planned_meals.servings, planned_meals.people,
			planned_meals.cooked_servings, planned_meals.leftover_of_id, planned_meals.quick_name,
			planned_meals.quick_calories, planned_meals.quick_protein, planned_meals.quick_carbs,
			planned_meals.quick_fat, planned_meals.quick_fiber,
			COALESCE(planned_meals.quick_name, foods.name, recipes.name, '') as name, foods.brand`+nutrients+`,
			foods.serving_size, foods.serving_unit, recipes.total_servings,
			COALESCE(foods.image_url, recipes.image_url) as image_url,
			COALESCE(foods.rating, recipes.rating) as rating,
			EXISTS (SELECT 1 FROM food_entries WHERE food_entries.planned_meal_id = planned_meals.id) as logged,
			planned_meals.created_at, planned_meals.updated_at
		from planned_meals
		left join foods on planned_meals.food_id = foods.id and foods.user_id = ?
		left join recipes on planned_meals.recipe_id = recipes.id and recipes.user_id = ?
		left join recipe_macros on recipe_macros.recipe_id = planned_meals.recipe_id
		?
		order by planned_meals.date asc, planned_meals.created_at asc, planned_meals.id asc`,
		foods.RecipeMacrosCTE(userID), userID, userID,
		db.Where(db.F("planned_meals.user_id = ?", userID), where)))
	if err != nil {
		return nil, err
	}
	return nutrition.Round(rows), nil
}

func inPeriod(from, to string) db.Frag {
	return db.F("(planned_meals.date >= ? and planned_meals.date <= ?)", from, to)
}

// List is listPlannedMeals.
func List(ctx context.Context, userID, from, to string) ([]Meal, error) {
	return selectMeals(ctx, app.DB(), userID, inPeriod(from, to))
}

// ListWithLeftovers is listPlannedMealsWithLeftovers: the planned meals of a
// period, and the ones outside it that eat their leftovers.
func ListWithLeftovers(ctx context.Context, q db.Q, userID, from, to string) ([]Meal, error) {
	meals, err := selectMeals(ctx, q, userID, inPeriod(from, to))
	if err != nil || len(meals) == 0 {
		return meals, err
	}
	ids := make([]string, len(meals))
	for i, m := range meals {
		ids[i] = m.ID
	}
	leftovers, err := selectMeals(ctx, q, userID, db.And(
		db.In(db.Raw("planned_meals.leftover_of_id"), ids),
		db.F("(planned_meals.date < ? or planned_meals.date > ?)", from, to)))
	if err != nil {
		return nil, err
	}
	return append(meals, leftovers...), nil
}

// Get is getPlannedMeal, nil without the meal.
func Get(ctx context.Context, userID, id string) (*Meal, error) {
	rows, err := selectMeals(ctx, app.DB(), userID, db.F("planned_meals.id = ?", id))
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

// text is `value ?? null` of a parsed field.
func text(o *js.Object, key string) *string {
	if s, ok := o.Get(key).(string); ok {
		return &s
	}
	return nil
}

// orNull is `value ?? null`.
func orNull(o *js.Object, key string) any {
	if v := o.Get(key); !js.IsUndefined(v) {
		return v
	}
	return nil
}

func same(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

var quickKeys = []string{"quickCalories", "quickProtein", "quickCarbs", "quickFat", "quickFiber"}

// sourcePatch: a new source replaces the old one; clearing the only one would
// leave nothing to eat, so nulls without a new source are ignored.
func sourcePatch(data *js.Object) *js.Object {
	noQuick := func() *js.Object {
		o := js.NewObject("quickName", nil)
		for _, key := range quickKeys {
			o.Set(key, nil)
		}
		return o
	}
	if id := text(data, "foodId"); id != nil && *id != "" {
		o := noQuick()
		o.Set("foodId", *id)
		o.Set("recipeId", nil)
		return o
	}
	if id := text(data, "recipeId"); id != nil && *id != "" {
		o := noQuick()
		o.Set("recipeId", *id)
		o.Set("foodId", nil)
		return o
	}
	o := js.NewObject()
	for _, key := range quickKeys {
		o.Set(key, data.Get(key))
	}
	if name := text(data, "quickName"); name != nil && *name != "" {
		o.Set("quickName", *name)
		o.Set("foodId", nil)
		o.Set("recipeId", nil)
	}
	return o
}

func assertPlannable(ctx context.Context, q db.Q, userID string, data *js.Object) error {
	if mealType := text(data, "mealType"); mealType != nil && *mealType != "" {
		ok, err := foods.ValidateMealType(ctx, userID, *mealType, q)
		if err != nil {
			return err
		}
		if !ok {
			return api.Fail(400, "Invalid meal type: "+*mealType)
		}
	}
	if id := text(data, "foodId"); id != nil && *id != "" {
		if err := ownership.AssertFood(ctx, q, userID, *id); err != nil {
			return err
		}
	}
	if id := text(data, "recipeId"); id != nil && *id != "" {
		return ownership.AssertRecipe(ctx, q, userID, *id)
	}
	return nil
}

type dish struct {
	ID           string  `db:"id"`
	FoodID       *string `db:"food_id"`
	RecipeID     *string `db:"recipe_id"`
	QuickName    *string `db:"quick_name"`
	LeftoverOfID *string `db:"leftover_of_id"`
}

// sameDish compares what is eaten; a keyword meal stays the same dish when only
// its text changes.
func sameDish(a, b dish) bool { return same(a.FoodID, b.FoodID) && same(a.RecipeID, b.RecipeID) }

func findDish(ctx context.Context, q db.Q, userID, id string) (*dish, error) {
	return db.One[dish](ctx, q, db.F(
		"select id, food_id, recipe_id, quick_name, leftover_of_id from planned_meals where id = ? and user_id = ?",
		id, userID))
}

// existingLeftoverSource is the meal that cooked the leftovers. It may be gone by
// the time an offline edit arrives: then this one cooks for itself. So does one
// that is another dish.
func existingLeftoverSource(ctx context.Context, q db.Q, userID string, leftoverOfID, ownID *string, of dish) (*string, error) {
	if leftoverOfID == nil || *leftoverOfID == "" {
		return nil, nil
	}
	seen := map[string]bool{}
	cook, err := findDish(ctx, q, userID, *leftoverOfID)
	for err == nil && cook != nil && cook.LeftoverOfID != nil && !seen[cook.ID] {
		seen[cook.ID] = true
		cook, err = findDish(ctx, q, userID, *cook.LeftoverOfID)
	}
	if err != nil || cook == nil || (ownID != nil && cook.ID == *ownID) || !sameDish(*cook, of) ||
		!same(cook.QuickName, of.QuickName) {
		return nil, err
	}
	return &cook.ID, nil
}

// unlinkLeftovers: a meal that became another dish no longer cooks for the ones
// that ate its leftovers.
func unlinkLeftovers(ctx context.Context, q db.Q, userID, id string) error {
	_, err := db.Exec(ctx, q, db.F("update planned_meals set ? where leftover_of_id = ? and user_id = ?",
		db.UpdateSet(db.PlannedMeals, js.NewObject("leftoverOfId", nil, "updatedAt", clock.Now())), id, userID))
	return err
}

func ownerGuard(table, userID string, editedAt *time.Time) db.Frag {
	return db.And(db.F(table+".user_id = ?", userID), lww.Guard(table+".updated_at", editedAt))
}

// writeMeal is writePlannedMeal; data is what plannedMealUpsertSchema parsed.
// It returns "" when the row is another user's or newer.
func writeMeal(ctx context.Context, q db.Q, userID string, data *js.Object, editedAt *time.Time) (string, error) {
	if err := assertPlannable(ctx, q, userID, data); err != nil {
		return "", err
	}
	id := text(data, "id")
	var previous *dish
	if id != nil && *id != "" {
		var err error
		if previous, err = findDish(ctx, q, userID, *id); err != nil {
			return "", err
		}
	}
	stamp := lww.Stamp(editedAt)
	source := sourcePatch(data)
	of := dish{FoodID: text(source, "foodId"), RecipeID: text(source, "recipeId"), QuickName: text(source, "quickName")}
	leftoverOfID, err := existingLeftoverSource(ctx, q, userID, text(data, "leftoverOfId"), id, of)
	if err != nil {
		return "", err
	}
	values := js.NewObject("userId", userID, "foodId", of.FoodID, "recipeId", of.RecipeID, "quickName", of.QuickName)
	for _, key := range quickKeys {
		values.Set(key, orNull(source, key))
	}
	for _, key := range []string{"date", "mealType", "servings", "people"} {
		values.Set(key, data.Get(key))
	}
	values.Set("cookedServings", orNull(data, "cookedServings"))
	values.Set("leftoverOfId", leftoverOfID)
	values.Set("updatedAt", stamp)
	row := values.Clone()
	if id != nil && *id != "" {
		row.Set("id", *id)
	}
	row.Set("createdAt", stamp)
	written, err := db.One[string](ctx, q, db.InsertInto(db.PlannedMeals, row).Append(
		db.F("on conflict (id) do update set ? where ? returning id",
			db.UpdateSet(db.PlannedMeals, values), ownerGuard("planned_meals", userID, editedAt))))
	if err != nil || written == nil {
		return "", err
	}
	if previous != nil && !sameDish(*previous, of) {
		if err := unlinkLeftovers(ctx, q, userID, *written); err != nil {
			return "", err
		}
	}
	return *written, nil
}

// Upsert is upsertPlannedMeal: it creates or replaces a planned meal. Clients
// mint the id, so a retried upload lands on the same row, and the row of another
// user is never touched. It returns nil when nothing was written.
func Upsert(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Meal, error) {
	data, invalid := zod.ParseInto[*js.Object]("plannedMealUpsertSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	var id string
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		var err error
		id, err = writeMeal(ctx, tx, userID, data, editedAt)
		return err
	})
	if err != nil || id == "" {
		return nil, err
	}
	return Get(ctx, userID, id)
}

// PlanMeals is planMeals: several meals at once, all of them or none.
func PlanMeals(ctx context.Context, userID string, meals any) ([]Meal, error) {
	parsed, invalid := zod.ParseInto[*js.Object]("plannedMealsSchema", js.NewObject("meals", meals))
	if invalid != nil {
		return nil, invalid
	}
	var out []Meal
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		meals := parsed.Get("meals").([]any)
		ids := auth.AscendingUUIDs(len(meals))
		for index, meal := range meals {
			if err := planOne(ctx, tx, userID, ids[index], meal.(*js.Object)); err != nil {
				var refused *api.Error
				if errors.As(err, &refused) {
					return api.Fail(refused.Status, fmt.Sprintf("meals[%d]: %s", index, refused.Message))
				}
				return err
			}
		}
		var err error
		out, err = selectMeals(ctx, tx, userID, db.In(db.Raw("planned_meals.id"), ids))
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func planOne(ctx context.Context, q db.Q, userID, id string, meal *js.Object) error {
	fields := meal.Clone()
	fields.Set("id", id)
	if cook := text(fields, "leftoverOfId"); cook != nil && *cook != "" {
		found, err := findDish(ctx, q, userID, *cook)
		if err != nil {
			return err
		}
		if found == nil {
			return api.Fail(404, "Planned meal of leftoverOfId not found")
		}
	}
	_, err := writeMeal(ctx, q, userID, fields, nil)
	return err
}

// Update is updatePlannedMeal. It returns nil when there is no such meal or a
// newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Meal, error) {
	data, invalid := zod.ParseInto[*js.Object]("plannedMealUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	updated := false
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if err := assertPlannable(ctx, tx, userID, data); err != nil {
			return err
		}
		previous, err := findDish(ctx, tx, userID, id)
		if err != nil || previous == nil {
			return err
		}
		source := sourcePatch(data)
		of := *previous
		for key, field := range map[string]**string{"foodId": &of.FoodID, "recipeId": &of.RecipeID, "quickName": &of.QuickName} {
			if source.Has(key) {
				*field = text(source, key)
			}
		}
		swapped := !sameDish(*previous, of)
		set := source.Clone()
		for _, key := range []string{"date", "mealType", "servings", "people"} {
			set.Set(key, data.Get(key))
		}
		cooked, leftover := data.Get("cookedServings"), data.Get("leftoverOfId")
		if swapped {
			cooked, leftover = orNull(data, "cookedServings"), orNull(data, "leftoverOfId")
		}
		set.Set("cookedServings", cooked)
		if !js.IsUndefined(leftover) {
			var wanted *string
			if s, ok := leftover.(string); ok {
				wanted = &s
			}
			cook, err := existingLeftoverSource(ctx, tx, userID, wanted, &id, of)
			if err != nil {
				return err
			}
			set.Set("leftoverOfId", cook)
		}
		set.Set("updatedAt", lww.Stamp(editedAt))
		row, err := db.One[string](ctx, tx, db.F("update planned_meals set ? where ? returning id",
			db.UpdateSet(db.PlannedMeals, set),
			db.And(db.F("planned_meals.id = ?", id), ownerGuard("planned_meals", userID, editedAt))))
		if err != nil || row == nil {
			return err
		}
		updated = true
		if swapped {
			return unlinkLeftovers(ctx, tx, userID, id)
		}
		return nil
	})
	if err != nil || !updated {
		return nil, err
	}
	return Get(ctx, userID, id)
}

// Delete is deletePlannedMeal.
func Delete(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from planned_meals where id = ? and user_id = ?", id, userID))
	return n > 0, err
}
