// Package supplements is the supplements a user takes, the foods behind their
// ingredients and the days they were taken.
package supplements

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/schedule"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type Ingredient struct {
	ID           string      `json:"id" db:"id"`
	SupplementID string      `json:"supplementId" db:"supplement_id"`
	FoodID       string      `json:"foodId" db:"food_id"`
	Servings     float64     `json:"servings" db:"servings"`
	SortOrder    int         `json:"sortOrder" db:"sort_order"`
	Food         db.FoodsRow `json:"food" db:"food."`
}

// Supplement is SupplementWithIngredients.
type Supplement struct {
	db.SupplementsRow
	Ingredients []Ingredient `json:"ingredients"`
}

func days(stored *[]int) []int {
	if stored == nil {
		return nil
	}
	return *stored
}

// ScheduleOf is what decides on which days a stored supplement is due.
func ScheduleOf(row db.SupplementsRow) schedule.Supplement {
	return schedule.Supplement{
		ScheduleRule:      row.ScheduleRule,
		ScheduleType:      row.ScheduleType,
		ScheduleDays:      days(row.ScheduleDays),
		ScheduleStartDate: row.ScheduleStartDate,
	}
}

// withScheduleRule reports the stored rule, else the one the legacy fields describe.
func withScheduleRule(row db.SupplementsRow) db.SupplementsRow {
	rule, ok := schedule.Resolved(ScheduleOf(row))
	row.ScheduleRule = nil
	if ok {
		row.ScheduleRule = &rule
	}
	return row
}

func intsOf(v any) []int {
	switch x := v.(type) {
	case []int:
		return x
	case []any:
		out := make([]int, 0, len(x))
		for _, item := range x {
			if n, ok := item.(float64); ok && n == float64(int(n)) {
				out = append(out, int(n))
			}
		}
		return out
	}
	return nil
}

func columnsOfRule(rule schedule.Rule) *js.Object {
	legacy := schedule.ToLegacy(rule)
	var legacyDays any
	if legacy.ScheduleDays != nil {
		legacyDays = legacy.ScheduleDays
	}
	return js.NewObject("scheduleRule", schedule.Format(rule), "scheduleType", legacy.ScheduleType, "scheduleDays", legacyDays)
}

const needsSchedule = "scheduleRule or scheduleType is required"

// ResolveScheduleWrite is resolveScheduleWrite: the scheduleRule, scheduleType
// and scheduleDays a write stores, or nil when a change (stored given) names no
// schedule.
func ResolveScheduleWrite(input *js.Object, stored *db.SupplementsRow) (*js.Object, error) {
	given := input.Get("scheduleRule")
	if !js.IsNullish(given) {
		text, _ := given.(string)
		rule, ok := schedule.Parse(text)
		if !ok {
			return nil, api.Fail(400, "scheduleRule is not a supported recurrence rule")
		}
		return columnsOfRule(rule), nil
	}

	kind, sent := input.Get("scheduleType"), input.Get("scheduleDays")
	if js.IsUndefined(kind) && js.IsUndefined(sent) {
		if stored != nil {
			return nil, nil
		}
		return nil, api.Fail(400, needsSchedule)
	}

	if js.IsNullish(kind) && stored != nil {
		kind = stored.ScheduleType
	}
	if js.IsUndefined(sent) {
		sent = nil
		if stored != nil && stored.ScheduleDays != nil {
			sent = *stored.ScheduleDays
		}
	}
	if js.IsUndefined(kind) {
		return nil, api.Fail(400, needsSchedule)
	}
	scheduleType, _ := kind.(string)
	derived, ok := schedule.FromLegacy(scheduleType, intsOf(sent))
	if !ok {
		return nil, api.Fail(400, "scheduleDays required for weekly/specific_days schedules")
	}
	derivedRule := schedule.Format(derived)

	if js.IsUndefined(given) && stored != nil && stored.ScheduleRule != nil {
		storedRule, ruled := schedule.Parse(*stored.ScheduleRule)
		storedLegacy, legacy := schedule.FromLegacy(stored.ScheduleType, days(stored.ScheduleDays))
		if ruled && legacy && schedule.Format(storedLegacy) == derivedRule {
			return js.NewObject("scheduleRule", schedule.Format(storedRule), "scheduleType", scheduleType, "scheduleDays", sent), nil
		}
	}
	return js.NewObject("scheduleRule", derivedRule, "scheduleType", scheduleType, "scheduleDays", sent), nil
}

// foodObject is a stored food under its property names.
func foodObject(food db.FoodsRow) (*js.Object, error) {
	v, err := js.Parse(js.Stringify(food))
	if err != nil {
		return nil, err
	}
	object, _ := v.(*js.Object)
	return object, nil
}

// fillDoseNutrients gives a backing food that says nothing about its contents
// the nutrient its name and dose spell out.
func fillDoseNutrients(ctx context.Context, q db.Q, food db.FoodsRow) error {
	if food.Kind != "supplement" {
		return nil
	}
	object, err := foodObject(food)
	if err != nil || StatesNutrition(object) {
		return err
	}
	found := Nutrients(food.Name, food.IngredientsText)
	if found == nil {
		return nil
	}
	_, err = db.Exec(ctx, q, db.F("update foods set ? where id = ?", db.UpdateSet(db.Foods, found), food.ID))
	return err
}

func optionalText(v any) *string {
	if s, ok := v.(string); ok {
		return &s
	}
	return nil
}

func resolveIngredient(ctx context.Context, q db.Q, userID string, ingredient *js.Object, current []Ingredient) (string, float64, error) {
	servings, ok := ingredient.Get("servings").(float64)
	if !ok {
		servings = 1
	}
	if foodID, _ := ingredient.Get("foodId").(string); foodID != "" {
		existing, err := db.One[db.FoodsRow](ctx, q, db.F("select ? from foods where id = ? and user_id = ?",
			db.Foods.Columns(""), foodID, userID))
		if err != nil {
			return "", 0, err
		}
		if existing == nil {
			return "", 0, api.Fail(404, "Food not found")
		}
		return foodID, servings, fillDoseNutrients(ctx, q, *existing)
	}
	inline, ok := ingredient.Get("food").(*js.Object)
	if !ok {
		return "", 0, errors.New("Ingredient must provide foodId or food")
	}
	states := StatesNutrition(inline)
	name, _ := inline.Get("name").(string)
	dose := optionalText(inline.Get("ingredientsText"))
	// The apps send every ingredient as a new food on each save, without the
	// nutrients the stored one may carry and always with one serving: an
	// unchanged ingredient keeps its food and servings.
	if !states {
		at := slices.IndexFunc(current, func(c Ingredient) bool {
			return IsSameIngredient(c.Food.Name, c.Food.IngredientsText, name, dose)
		})
		if at >= 0 {
			kept := current[at]
			if servings == 1 {
				servings = kept.Servings
			}
			return kept.FoodID, servings, fillDoseNutrients(ctx, q, kept.Food)
		}
	}
	row := foods.ToInsert(userID, inline)
	if !states {
		if found := Nutrients(name, dose); found != nil {
			row.Assign(found)
		}
	}
	// Backing foods carry no barcode: they are internal rows, and one would
	// collide with the unique index.
	row.Set("kind", "supplement").Set("barcode", nil)
	id, err := db.One[string](ctx, q, db.InsertInto(db.Foods, row).Append(db.Raw(`returning "id"`)))
	if err != nil {
		return "", 0, err
	}
	if id == nil {
		return "", 0, errors.New("Failed to create backing food")
	}
	return *id, servings, nil
}

func insertIngredients(ctx context.Context, q db.Q, userID, supplementID string, ingredients []any, current []Ingredient) error {
	if len(ingredients) == 0 {
		return nil
	}
	rows := make([]*js.Object, len(ingredients))
	for i, item := range ingredients {
		ingredient, _ := item.(*js.Object)
		foodID, servings, err := resolveIngredient(ctx, q, userID, ingredient, current)
		if err != nil {
			return err
		}
		sortOrder := ingredient.Get("sortOrder")
		if js.IsNullish(sortOrder) {
			sortOrder = float64(i)
		}
		rows[i] = js.NewObject("supplementId", supplementID, "foodId", foodID, "servings", servings, "sortOrder", sortOrder)
	}
	_, err := db.Exec(ctx, q, db.InsertInto(db.SupplementIngredients, rows...))
	return err
}

// reapOrphanedBackingFoods deletes the candidates that are backing foods no
// ingredient and no entry refers to any more.
func reapOrphanedBackingFoods(ctx context.Context, q db.Q, userID string, candidates []string) error {
	if len(candidates) == 0 {
		return nil
	}
	_, err := db.Exec(ctx, q, db.F(`delete from foods where (foods.user_id = ? and foods.kind = ? and ?
		and NOT EXISTS (SELECT 1 FROM supplement_ingredients WHERE supplement_ingredients.food_id = foods.id)
		and NOT EXISTS (SELECT 1 FROM food_entries WHERE food_entries.food_id = foods.id))`,
		userID, "supplement", db.In(db.Raw("foods.id"), candidates)))
	return err
}

func loadIngredients(ctx context.Context, q db.Q, where db.Frag) ([]Ingredient, error) {
	return db.All[Ingredient](ctx, q, db.F(`select supplement_ingredients.id as id,
		supplement_ingredients.supplement_id as supplement_id, supplement_ingredients.food_id as food_id,
		supplement_ingredients.servings as servings, supplement_ingredients.sort_order as sort_order, ?
		from supplement_ingredients inner join foods on foods.id = supplement_ingredients.food_id
		where ? order by supplement_ingredients.sort_order`, db.Foods.ColumnsAs("foods", "food."), where))
}

func ingredientsOf(ctx context.Context, q db.Q, supplementID string) ([]Ingredient, error) {
	return loadIngredients(ctx, q, db.F("supplement_ingredients.supplement_id = ?", supplementID))
}

// List is listSupplements.
func List(ctx context.Context, userID string, activeOnly bool) ([]Supplement, error) {
	where := db.F("user_id = ?", userID)
	if activeOnly {
		where = db.And(where, db.F("is_active = ?", true))
	}
	rows, err := db.All[db.SupplementsRow](ctx, app.DB(), db.F("select ? from supplements where ? order by sort_order, name",
		db.Supplements.Columns(""), where))
	if err != nil {
		return nil, err
	}
	out := make([]Supplement, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	ingredients, err := loadIngredients(ctx, app.DB(), db.In(db.Raw("supplement_ingredients.supplement_id"), ids))
	if err != nil {
		return nil, err
	}
	for i, r := range rows {
		out[i] = Supplement{withScheduleRule(r), []Ingredient{}}
		for _, ingredient := range ingredients {
			if ingredient.SupplementID == r.ID {
				out[i].Ingredients = append(out[i].Ingredients, ingredient)
			}
		}
	}
	return out, nil
}

// Get is getSupplementById, nil for a supplement that is not the user's.
func Get(ctx context.Context, userID, id string) (*Supplement, error) {
	row, err := db.One[db.SupplementsRow](ctx, app.DB(), db.F("select ? from supplements where id = ? and user_id = ?",
		db.Supplements.Columns(""), id, userID))
	if err != nil || row == nil {
		return nil, err
	}
	ingredients, err := ingredientsOf(ctx, app.DB(), id)
	if err != nil {
		return nil, err
	}
	return &Supplement{withScheduleRule(*row), ingredients}, nil
}

func orNull(data *js.Object, key string) any {
	if v := data.Get(key); !js.IsUndefined(v) {
		return v
	}
	return nil
}

func or(v, fallback any) any {
	if v == nil {
		return fallback
	}
	return v
}

// Create is createSupplement.
func Create(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Supplement, error) {
	data, invalid := zod.ParseInto[*js.Object]("supplementCreateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	columns, err := ResolveScheduleWrite(data, nil)
	if err != nil {
		return nil, err
	}
	// Before the transaction: a second connection inside it can be one too many.
	start := orNull(data, "scheduleStartDate")
	if start == nil {
		zone, err := preferences.UserTimeZone(ctx, userID)
		if err != nil {
			return nil, err
		}
		if start, err = dates.Today(zone); err != nil {
			return nil, err
		}
	}
	var out *Supplement
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		row := js.NewObject("userId", userID, "name", data.Get("name")).Assign(columns).Assign(js.NewObject(
			"scheduleStartDate", start,
			"isActive", or(orNull(data, "isActive"), true),
			"sortOrder", or(orNull(data, "sortOrder"), 0.0),
			"timeOfDay", orNull(data, "timeOfDay"),
			"reminderTimes", orNull(data, "reminderTimes"),
			"updatedAt", lww.Stamp(editedAt),
		))
		created, err := db.One[db.SupplementsRow](ctx, tx, db.InsertInto(db.Supplements, row).Append(db.Supplements.Returning()))
		if err != nil {
			return err
		}
		if created == nil {
			return errors.New("Failed to create supplement")
		}
		given, _ := data.Get("ingredients").([]any)
		if err := insertIngredients(ctx, tx, userID, created.ID, given, nil); err != nil {
			return err
		}
		ingredients, err := ingredientsOf(ctx, tx, created.ID)
		if err != nil {
			return err
		}
		out = &Supplement{withScheduleRule(*created), ingredients}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// Update is updateSupplement. It returns nil when no row matched, or when a
// newer edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Supplement, error) {
	data, invalid := zod.ParseInto[*js.Object]("supplementUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	var out *Supplement
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		var columns *js.Object
		if !js.IsNullish(data.Get("scheduleRule")) || !js.IsUndefined(data.Get("scheduleType")) ||
			!js.IsUndefined(data.Get("scheduleDays")) {
			stored, err := db.One[db.SupplementsRow](ctx, tx, db.F("select ? from supplements where id = ? and user_id = ?",
				db.Supplements.Columns(""), id, userID))
			if err != nil || stored == nil {
				return err
			}
			if columns, err = ResolveScheduleWrite(data, stored); err != nil {
				return err
			}
		}

		set := data.Clone()
		for _, key := range []string{"ingredients", "scheduleRule", "scheduleType", "scheduleDays"} {
			set.Delete(key)
		}
		if columns != nil {
			set.Assign(columns)
		}
		set.Set("updatedAt", lww.Stamp(editedAt))
		updated, err := db.One[db.SupplementsRow](ctx, tx, db.F("update supplements set ? ? ?",
			db.UpdateSet(db.Supplements, set),
			db.Where(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt)),
			db.Supplements.Returning()))
		if err != nil || updated == nil {
			return err
		}

		if given, ok := data.Get("ingredients").([]any); ok {
			current, err := ingredientsOf(ctx, tx, id)
			if err != nil {
				return err
			}
			old := make([]string, len(current))
			for i, c := range current {
				old[i] = c.FoodID
			}
			if _, err := db.Exec(ctx, tx, db.F("delete from supplement_ingredients where supplement_id = ?", id)); err != nil {
				return err
			}
			if err := insertIngredients(ctx, tx, userID, id, given, current); err != nil {
				return err
			}
			if err := reapOrphanedBackingFoods(ctx, tx, userID, old); err != nil {
				return err
			}
		}

		ingredients, err := ingredientsOf(ctx, tx, id)
		if err != nil {
			return err
		}
		out = &Supplement{withScheduleRule(*updated), ingredients}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// Delete is deleteSupplement: its entries stay as ordinary food entries.
func Delete(ctx context.Context, userID, id string) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		backing, err := db.All[string](ctx, tx, db.F("select food_id from supplement_ingredients where supplement_id = ?", id))
		if err != nil {
			return err
		}
		if _, err := db.Exec(ctx, tx, db.F("update food_entries set supplement_id = null where supplement_id = ? and user_id = ?",
			id, userID)); err != nil {
			return err
		}
		if _, err := db.Exec(ctx, tx, db.F("delete from supplements where id = ? and user_id = ?", id, userID)); err != nil {
			return err
		}
		return reapOrphanedBackingFoods(ctx, tx, userID, backing)
	})
}

// ErrNotFound is what Log fails with for a supplement without ingredients of the
// user's.
var ErrNotFound = errors.New("Supplement not found")

// Taken is what logging a supplement wrote.
type Taken struct {
	SupplementID string    `json:"supplementId"`
	Date         string    `json:"date"`
	TakenAt      time.Time `json:"takenAt"`
	EntryIDs     []string  `json:"entryIds"`
}

// Log is logSupplement: one entry per food of the supplement, once a day.
func Log(ctx context.Context, userID, supplementID, date string) (*Taken, error) {
	type part struct {
		FoodID   string  `db:"food_id"`
		Servings float64 `db:"servings"`
	}
	ingredients, err := db.All[part](ctx, app.DB(), db.F(`
		select supplement_ingredients.food_id, supplement_ingredients.servings from supplement_ingredients
		inner join supplements on supplements.id = supplement_ingredients.supplement_id
		where (supplement_ingredients.supplement_id = ? and supplements.user_id = ?)
		order by supplement_ingredients.sort_order`, supplementID, userID))
	if err != nil {
		return nil, err
	}
	if len(ingredients) == 0 {
		return nil, ErrNotFound
	}
	takenAt := clock.Now()
	// Ingredients of one food are added up: the unique index would drop the second.
	var order []string
	servings := map[string]float64{}
	for _, ingredient := range ingredients {
		if _, ok := servings[ingredient.FoodID]; !ok {
			order = append(order, ingredient.FoodID)
		}
		servings[ingredient.FoodID] += ingredient.Servings
	}
	ids := auth.AscendingUUIDs(len(order))
	rows := make([]*js.Object, len(order))
	for i, foodID := range order {
		rows[i] = js.NewObject("id", ids[i], "userId", userID, "foodId", foodID, "supplementId", supplementID, "date", date,
			"mealType", "Snacks", "servings", servings[foodID], "eatenAt", takenAt)
	}
	if _, err := db.Exec(ctx, app.DB(), db.InsertInto(db.FoodEntries, rows...).Append(db.Raw("on conflict do nothing"))); err != nil {
		return nil, err
	}

	type entry struct {
		ID      string    `db:"id"`
		EatenAt time.Time `db:"eaten_at"`
	}
	persisted, err := db.All[entry](ctx, app.DB(), db.F(
		"select id, eaten_at from food_entries where (user_id = ? and supplement_id = ? and date = ?) order by id asc",
		userID, supplementID, date))
	if err != nil {
		return nil, err
	}
	if len(persisted) == 0 {
		return nil, errors.New("Failed to log supplement")
	}
	taken := &Taken{SupplementID: supplementID, Date: date, TakenAt: persisted[0].EatenAt}
	for _, e := range persisted {
		taken.EntryIDs = append(taken.EntryIDs, e.ID)
	}
	return taken, nil
}

// Unlog is unlogSupplement.
func Unlog(ctx context.Context, userID, supplementID, date string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from food_entries where (user_id = ? and supplement_id = ? and date = ?)",
		userID, supplementID, date))
	return err
}

type DayLog struct {
	SupplementID *string   `json:"supplementId" db:"supplement_id"`
	TakenAt      time.Time `json:"takenAt" db:"taken_at"`
}

// LogsForDate is getLogsForDate.
func LogsForDate(ctx context.Context, userID, date string) ([]DayLog, error) {
	return db.All[DayLog](ctx, app.DB(), db.F(`
		select supplement_id, min(eaten_at) as taken_at from food_entries
		where (user_id = ? and date = ? and supplement_id IS NOT NULL) group by supplement_id`, userID, date))
}

type RangeLog struct {
	SupplementID   *string   `json:"supplementId" db:"supplement_id"`
	Date           string    `json:"date" db:"date"`
	TakenAt        time.Time `json:"takenAt" db:"taken_at"`
	SupplementName string    `json:"supplementName" db:"name"`
}

// LogsForRange is getLogsForRange.
func LogsForRange(ctx context.Context, userID, from, to string) ([]RangeLog, error) {
	return db.All[RangeLog](ctx, app.DB(), db.F(`
		select food_entries.supplement_id, food_entries.date, min(food_entries.eaten_at) as taken_at, supplements.name
		from food_entries inner join supplements on supplements.id = food_entries.supplement_id
		where (food_entries.user_id = ? and food_entries.date >= ? and food_entries.date <= ?
			and food_entries.supplement_id IS NOT NULL)
		group by food_entries.supplement_id, food_entries.date, supplements.name
		order by food_entries.date desc, supplements.name`, userID, from, to))
}

type ChecklistItem struct {
	Supplement Supplement `json:"supplement"`
	Taken      bool       `json:"taken"`
	TakenAt    *time.Time `json:"takenAt"`
}

// Checklist is getSupplementChecklist: the supplements due on a day.
func Checklist(ctx context.Context, userID, date string) ([]ChecklistItem, error) {
	var all []Supplement
	var logs []DayLog
	err := db.Retry(ctx, func() (err error) {
		if all, err = List(ctx, userID, true); err != nil {
			return err
		}
		logs, err = LogsForDate(ctx, userID, date)
		return err
	})
	if err != nil {
		return nil, err
	}
	out := []ChecklistItem{}
	for _, s := range all {
		if !schedule.IsScheduledOn(ScheduleOf(s.SupplementsRow), date) {
			continue
		}
		item := ChecklistItem{Supplement: s}
		for _, log := range logs {
			if log.SupplementID != nil && *log.SupplementID == s.ID {
				item.Taken, item.TakenAt = true, &log.TakenAt
			}
		}
		out = append(out, item)
	}
	return out, nil
}
