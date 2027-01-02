package foods

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

// ValidateMealType accepts the four defaults and the user's custom meal types.
func ValidateMealType(ctx context.Context, userID, mealType string, q db.Q) (bool, error) {
	if slices.Contains(meals.DefaultMealTypes, mealType) {
		return true, nil
	}
	if q == nil {
		q = app.DB()
	}
	found, err := db.One[string](ctx, q, db.F("select id from custom_meal_types where user_id = ? and name = ? limit 1", userID, mealType))
	return found != nil, err
}

// EntryMacroColumns is entryMacroColumns: food_name and the per serving macros
// of an entry, for a statement that starts with RecipeMacrosCTE and left-joins
// foods, recipes and recipe_macros to food_entries.
func EntryMacroColumns() db.Frag {
	columns := []db.Frag{db.Raw("COALESCE(food_entries.quick_name, foods.name, recipes.name) as food_name")}
	// A quick entry without a macro reads as 0: clients decode non-null numbers.
	for _, name := range macroNames {
		columns = append(columns, db.Raw("COALESCE(food_entries.quick_"+name+", foods."+name+", recipe_macros.rm_"+name+", 0) as "+name))
	}
	return db.Join(", ", columns...)
}

// entryJoins follow `from food_entries` in the statements that show entries.
func entryJoins(userID string) db.Frag {
	return db.F(`
		left join foods on (food_entries.food_id = foods.id and foods.user_id = ?)
		left join recipes on (food_entries.recipe_id = recipes.id and recipes.user_id = ?)
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id`, userID, userID)
}

const quickColumns = `food_entries.quick_name, food_entries.quick_calories, food_entries.quick_protein,
	food_entries.quick_carbs, food_entries.quick_fat, food_entries.quick_fiber, food_entries.quick_nutrients`

type quickValues struct {
	QuickName      *string  `json:"quickName" db:"quick_name"`
	QuickCalories  *float64 `json:"quickCalories" db:"quick_calories"`
	QuickProtein   *float64 `json:"quickProtein" db:"quick_protein"`
	QuickCarbs     *float64 `json:"quickCarbs" db:"quick_carbs"`
	QuickFat       *float64 `json:"quickFat" db:"quick_fat"`
	QuickFiber     *float64 `json:"quickFiber" db:"quick_fiber"`
	QuickNutrients any      `json:"quickNutrients" db:"quick_nutrients"`
}

type entryMacros struct {
	FoodName *string `json:"foodName" db:"food_name"`
	Macros
}

// DayEntry is an entry of listEntriesByDate.
type DayEntry struct {
	ID       string  `json:"id" db:"id"`
	MealType string  `json:"mealType" db:"meal_type"`
	Servings float64 `json:"servings" db:"servings"`
	Notes    *string `json:"notes" db:"notes"`
	FoodID   *string `json:"foodId" db:"food_id"`
	RecipeID *string `json:"recipeId" db:"recipe_id"`
	quickValues
	entryMacros
	ImageURL      *string    `json:"imageUrl" db:"image_url"`
	EatenAt       time.Time  `json:"eatenAt" db:"eaten_at"`
	CreatedAt     *time.Time `json:"createdAt" db:"created_at"`
	PlannedMealID *string    `json:"plannedMealId" db:"planned_meal_id"`
	ServingSize   *float64   `json:"servingSize" db:"serving_size"`
	ServingUnit   *string    `json:"servingUnit" db:"serving_unit"`
}

type DayEntries struct {
	Items []DayEntry `json:"items"`
	Total int        `json:"total"`
}

// entryOrder lists entries as they were logged; an import gives all its entries
// one created_at.
const entryOrder = `order by food_entries.date asc, food_entries.created_at asc, food_entries.eaten_at asc, food_entries.id asc`

// ListByDate is listEntriesByDate; its defaults are 100 and 0.
func ListByDate(ctx context.Context, userID, date string, limit, offset float64) (DayEntries, error) {
	where := db.F("(food_entries.user_id = ? and food_entries.date = ?)", userID, date)
	var skip db.Frag
	if offset != 0 {
		skip = db.F("offset ?", offset)
	}
	items, err := db.All[DayEntry](ctx, app.DB(), db.F(`?
		select food_entries.id, food_entries.meal_type, food_entries.servings, food_entries.notes,
			food_entries.food_id, food_entries.recipe_id, `+quickColumns+`, ?,
			COALESCE(foods.image_url, recipes.image_url) as image_url, food_entries.eaten_at,
			food_entries.created_at, food_entries.planned_meal_id, foods.serving_size, foods.serving_unit
		from food_entries ? where ? `+entryOrder+` limit ?`,
		RecipeMacrosCTE(userID), EntryMacroColumns(), entryJoins(userID), where, limit).Append(skip))
	if err != nil {
		return DayEntries{}, err
	}
	total, err := countRows(ctx, app.DB(), db.F("select count(*) from food_entries where ?", where))
	if err != nil {
		return DayEntries{}, err
	}
	return DayEntries{Items: nutrition.Round(items), Total: total}, nil
}

// RangeEntry is the macro-only projection of listEntriesByDateRange.
type RangeEntry struct {
	ID       string  `json:"id" db:"id"`
	Date     string  `json:"date" db:"date"`
	MealType string  `json:"mealType" db:"meal_type"`
	Servings float64 `json:"servings" db:"servings"`
	Notes    *string `json:"notes" db:"notes"`
	FoodID   *string `json:"foodId" db:"food_id"`
	RecipeID *string `json:"recipeId" db:"recipe_id"`
	entryMacros
}

func dateRange(userID, startDate, endDate string) db.Frag {
	return db.F("(food_entries.user_id = ? and food_entries.date >= ? and food_entries.date <= ?)", userID, startDate, endDate)
}

// ListByDateRange is listEntriesByDateRange. eatenOnly leaves out what
// supplement logs wrote.
func ListByDateRange(ctx context.Context, userID, startDate, endDate string, eatenOnly bool) ([]RangeEntry, error) {
	var eaten db.Frag
	if eatenOnly {
		eaten = ownership.IsEatenEntry()
	}
	rows, err := db.All[RangeEntry](ctx, app.DB(), db.F(`?
		select food_entries.id, food_entries.date, food_entries.meal_type, food_entries.servings,
			food_entries.notes, food_entries.food_id, food_entries.recipe_id, ?
		from food_entries ? where ? `+entryOrder,
		RecipeMacrosCTE(userID), EntryMacroColumns(), entryJoins(userID), db.And(dateRange(userID, startDate, endDate), eaten)))
	if err != nil {
		return nil, err
	}
	return nutrition.Round(rows), nil
}

// DetailedEntry is the full shape the apps download.
type DetailedEntry struct {
	ID            string     `json:"id" db:"id"`
	Date          string     `json:"date" db:"date"`
	MealType      string     `json:"mealType" db:"meal_type"`
	Servings      float64    `json:"servings" db:"servings"`
	Notes         *string    `json:"notes" db:"notes"`
	FoodID        *string    `json:"foodId" db:"food_id"`
	RecipeID      *string    `json:"recipeId" db:"recipe_id"`
	SupplementID  *string    `json:"supplementId" db:"supplement_id"`
	EatenAt       time.Time  `json:"eatenAt" db:"eaten_at"`
	CreatedAt     *time.Time `json:"createdAt" db:"created_at"`
	PlannedMealID *string    `json:"plannedMealId" db:"planned_meal_id"`
	quickValues
	ServingSize *float64 `json:"servingSize" db:"serving_size"`
	ServingUnit *string  `json:"servingUnit" db:"serving_unit"`
	entryMacros
}

// ListByDateRangeDetailed is listEntriesByDateRangeDetailed.
func ListByDateRangeDetailed(ctx context.Context, userID, startDate, endDate string) ([]DetailedEntry, error) {
	rows, err := db.All[DetailedEntry](ctx, app.DB(), db.F(`?
		select food_entries.id, food_entries.date, food_entries.meal_type, food_entries.servings,
			food_entries.notes, food_entries.food_id, food_entries.recipe_id, food_entries.supplement_id,
			food_entries.eaten_at, food_entries.created_at, food_entries.planned_meal_id, `+quickColumns+`,
			foods.serving_size, foods.serving_unit, ?
		from food_entries ? where ? `+entryOrder,
		RecipeMacrosCTE(userID), EntryMacroColumns(), entryJoins(userID), dateRange(userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}
	return nutrition.Round(rows), nil
}

// EntryOfPlannedMeal is getEntryOfPlannedMeal, nil while the meal is not logged.
func EntryOfPlannedMeal(ctx context.Context, q db.Q, userID, plannedMealID string) (*db.FoodEntriesRow, error) {
	if q == nil {
		q = app.DB()
	}
	return db.One[db.FoodEntriesRow](ctx, q, db.F("select ? from food_entries where planned_meal_id = ? and user_id = ?",
		db.FoodEntries.Columns(""), plannedMealID, userID))
}

// existingPlannedMeal is the id when the user has that planned meal, else nil.
func existingPlannedMeal(ctx context.Context, q db.Q, userID, id string) (*string, error) {
	if id == "" {
		return nil, nil
	}
	return db.One[string](ctx, q, db.F("select id from planned_meals where id = ? and user_id = ?", id, userID))
}

// quickNutrientsOf is normalizeQuickNutrients: an empty record is none.
func quickNutrientsOf(v any) any {
	if o, ok := v.(*js.Object); ok && o.Len() > 0 {
		return o
	}
	return nil
}

func dateOf(value any) (time.Time, error) {
	s, _ := value.(string)
	t, ok := js.ParseDate(s)
	if !ok {
		return t, errors.New("Invalid time value")
	}
	return t, nil
}

func text(data *js.Object, key string) string {
	s, _ := data.Get(key).(string)
	return s
}

// assertReferences refuses foods and recipes the caller does not own.
func assertReferences(ctx context.Context, q db.Q, userID string, data *js.Object) error {
	if id := text(data, "foodId"); id != "" {
		if err := ownership.AssertFood(ctx, q, userID, id); err != nil {
			return err
		}
	}
	if id := text(data, "recipeId"); id != "" {
		return ownership.AssertRecipe(ctx, q, userID, id)
	}
	return nil
}

func assertMealType(ctx context.Context, userID, mealType string, q db.Q) error {
	ok, err := ValidateMealType(ctx, userID, mealType, q)
	if err == nil && !ok {
		return api.Fail(400, "Invalid meal type: "+mealType)
	}
	return err
}

// EntryInternal is what the server's own writers choose about an entry.
type EntryInternal struct {
	ID string
	Tx db.Q
}

// CreateEntry is createEntry. A meal is logged once: with a plannedMealId that
// has an entry, that entry is returned.
func CreateEntry(ctx context.Context, userID string, payload any, editedAt *time.Time, internal EntryInternal) (*db.FoodEntriesRow, error) {
	data, err := parse("entryCreateSchema", payload)
	if err != nil {
		return nil, err
	}
	q := internal.Tx
	if q == nil {
		q = app.DB()
	}
	if err := assertMealType(ctx, userID, text(data, "mealType"), q); err != nil {
		return nil, err
	}
	if err := assertReferences(ctx, q, userID, data); err != nil {
		return nil, err
	}
	plannedMealID, err := existingPlannedMeal(ctx, q, userID, text(data, "plannedMealId"))
	if err != nil {
		return nil, err
	}
	eatenAt := now()
	if text(data, "eatenAt") != "" {
		if eatenAt, err = dateOf(data.Get("eatenAt")); err != nil {
			return nil, err
		}
	}
	row := js.NewObject()
	if internal.ID != "" {
		row.Set("id", internal.ID)
	}
	row.Set("userId", userID).Set("plannedMealId", plannedMealID)
	for _, key := range []string{"foodId", "recipeId", "mealType", "servings", "notes", "date", "quickName",
		"quickCalories", "quickProtein", "quickCarbs", "quickFat", "quickFiber"} {
		row.Set(key, orNil(data, key))
	}
	row.Set("quickNutrients", quickNutrientsOf(data.Get("quickNutrients")))
	row.Set("eatenAt", eatenAt)
	// Several entries made in one transaction keep the order they were made in.
	row.Set("createdAt", db.Raw("clock_timestamp()"))
	// The client's edit time and not the arrival time, so an offline edit of the
	// same row made later still wins.
	row.Set("updatedAt", lww.Stamp(editedAt))

	var conflict db.Frag
	if internal.ID != "" || plannedMealID != nil {
		conflict = db.Raw("on conflict do nothing")
	}
	created, err := db.One[db.FoodEntriesRow](ctx, q, db.InsertInto(db.FoodEntries, row).Append(conflict, db.FoodEntries.Returning()))
	if err != nil {
		return nil, err
	}
	if created == nil && internal.ID != "" {
		created, err = db.One[db.FoodEntriesRow](ctx, q, db.F("select ? from food_entries where id = ? and user_id = ?",
			db.FoodEntries.Columns(""), internal.ID, userID))
		if err != nil {
			return nil, err
		}
	}
	if created == nil && plannedMealID != nil {
		if created, err = EntryOfPlannedMeal(ctx, q, userID, *plannedMealID); err != nil {
			return nil, err
		}
	}
	if created == nil {
		return nil, errors.New("Failed to create entry")
	}
	return created, nil
}

// EatenAtOnDate puts an instant on date keeping its wall-clock time in the
// zone; PostgreSQL resolves daylight saving.
func EatenAtOnDate(eatenAt db.Frag, date, timeZone string) db.Frag {
	return db.F("((?::date + (? AT TIME ZONE ?)::time) AT TIME ZONE ?)", date, eatenAt, timeZone, timeZone)
}

// ToEntryUpdate is toEntryUpdate: the columns a parsed entryUpdateSchema value
// sets. Only what the caller sent is touched.
func ToEntryUpdate(data *js.Object, timeZone string) (*js.Object, error) {
	update := data.Clone()
	update.Delete("eatenAt")
	if data.Has("notes") {
		update.Set("notes", orNil(data, "notes"))
	}
	if v := data.Get("quickNutrients"); !js.IsUndefined(v) {
		update.Set("quickNutrients", quickNutrientsOf(v))
	}
	if v := data.Get("eatenAt"); !js.IsUndefined(v) {
		eatenAt := now()
		if v != "" {
			var err error
			if eatenAt, err = dateOf(v); err != nil {
				return nil, err
			}
		}
		update.Set("eatenAt", eatenAt)
	} else if date := text(data, "date"); !js.IsUndefined(data.Get("date")) {
		update.Set("eatenAt", db.F(`CASE WHEN food_entries.date = ?::date THEN food_entries.eaten_at ELSE ? END`,
			date, EatenAtOnDate(db.Raw("food_entries.eaten_at"), date, timeZone)))
	}
	return update, nil
}

// UpdateEntry is updateEntry. It returns nil when no row matched, or when a
// newer edit is stored. q is a transaction of the caller's, or nil.
func UpdateEntry(ctx context.Context, userID, id string, payload any, editedAt *time.Time, q db.Q) (*db.FoodEntriesRow, error) {
	data, err := parse("entryUpdateSchema", payload)
	if err != nil {
		return nil, err
	}
	if q == nil {
		q = app.DB()
	}
	if mealType := text(data, "mealType"); mealType != "" {
		if err := assertMealType(ctx, userID, mealType, q); err != nil {
			return nil, err
		}
	}
	if err := assertReferences(ctx, q, userID, data); err != nil {
		return nil, err
	}
	timeZone := "UTC"
	if data.Has("date") && !data.Has("eatenAt") {
		if timeZone, err = preferences.UserTimeZone(ctx, userID); err != nil {
			return nil, err
		}
	}
	set, err := ToEntryUpdate(data, timeZone)
	if err != nil {
		return nil, err
	}
	set.Set("updatedAt", lww.Stamp(editedAt))
	return db.One[db.FoodEntriesRow](ctx, q, db.F("update food_entries set ? where ? ?", db.UpdateSet(db.FoodEntries, set),
		db.And(db.F("food_entries.id = ?", id), db.F("food_entries.user_id = ?", userID), lww.Guard("food_entries.updated_at", editedAt)),
		db.FoodEntries.Returning()))
}

type DeletedEntry struct {
	ID   string `json:"id" db:"id"`
	Date string `json:"date" db:"date"`
}

// DeleteEntry is deleteEntry, nil when nothing was deleted.
func DeleteEntry(ctx context.Context, userID, id string, editedAt *time.Time, q db.Q) (*DeletedEntry, error) {
	if q == nil {
		q = app.DB()
	}
	return db.One[DeletedEntry](ctx, q, db.F("delete from food_entries where ? returning id, date",
		db.And(db.F("food_entries.id = ?", id), db.F("food_entries.user_id = ?", userID), lww.Guard("food_entries.updated_at", editedAt))))
}

// CopyEntries is copyEntries: a day's entries again on another day, eaten at
// the same wall-clock time.
func CopyEntries(ctx context.Context, userID, fromDate, toDate string) ([]db.FoodEntriesRow, error) {
	entries, err := db.All[db.FoodEntriesRow](ctx, app.DB(), db.F("select ? from food_entries where user_id = ? and date = ? "+entryOrder,
		db.FoodEntries.Columns(""), userID, fromDate))
	if err != nil || len(entries) == 0 {
		return entries, err
	}
	timeZone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	ids := auth.AscendingUUIDs(len(entries))
	rows := make([]*js.Object, len(entries))
	for i, e := range entries {
		rows[i] = js.NewObject(
			"id", ids[i],
			"userId", userID,
			"foodId", e.FoodID,
			"recipeId", e.RecipeID,
			"mealType", e.MealType,
			"servings", e.Servings,
			"notes", e.Notes,
			"date", toDate,
			"eatenAt", EatenAtOnDate(db.F("?::timestamptz", js.ISOString(e.EatenAt)), toDate, timeZone),
			"quickName", e.QuickName,
			"quickCalories", e.QuickCalories,
			"quickProtein", e.QuickProtein,
			"quickCarbs", e.QuickCarbs,
			"quickFat", e.QuickFat,
			"quickFiber", e.QuickFiber,
			"quickNutrients", e.QuickNutrients,
		)
	}
	return db.All[db.FoodEntriesRow](ctx, app.DB(), db.InsertInto(db.FoodEntries, rows...).Append(db.FoodEntries.Returning()))
}
