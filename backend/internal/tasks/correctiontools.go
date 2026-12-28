package tasks

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const (
	maxEntryChangesPerCorrection = 30
	stateMaxChars                = 24_000
)

var sharedTools = []string{"search_foods", "list_recipes", "get_recipe", "find_food_by_barcode",
	"search_openfoodfacts", "search_swiss_food_database", "search_nutrient_database", "create_food"}

func isEntryTool(name string) bool {
	return name == "update_entry" || name == "delete_entry" || name == "log_food"
}

func isCorrectionTerminal(name string) bool { return name == "reply_to_user" }

const (
	stagedFoodNote = "Not saved yet: the food is created when reply_to_user saves your changes, and only if an entry uses it. Pass this foodId to update_entry or log_food."
	notInTask      = "Not an entry of this meal. Only the entries get_task_entries lists can be changed; entries of other meals belong to the user."
	notTaskFood    = "This food was not created for this meal, so it cannot be changed: it is the user's own and may be logged elsewhere. Switch the entry to a better existing food, or create a corrected food with create_food and switch the entry to it."
	sharedFood     = "This food was created for this meal, but it is now also logged outside this meal or used in a recipe or supplement, so it is the user's like any other food and changing it would rewrite those too. Create a corrected food with create_food and switch this meal's entries to it."
)

func correctionTools(nutrientDatabase, createFoods bool) []any {
	return toolSet("correction", nutrientDatabase, createFoods)
}

var (
	quickKeys = []string{"quickName", "quickCalories", "quickProtein", "quickCarbs", "quickFat", "quickFiber"}
	fieldKeys = append([]string{"foodId", "recipeId", "mealType", "servings", "eatenAt"}, quickKeys...)
	macroKeys = []string{"calories", "protein", "carbs", "fat", "fiber"}
)

type plannedEntry struct {
	id string
	// The entry as the diary has it, nil for one this correction adds; both
	// hold the values of fieldKeys.
	base, fields *js.Object
	deleted      bool
}

type recipeView struct {
	name          string
	totalServings float64
	perServing    map[string]float64
}

// correctionContext is CorrectionToolContext: the meal and everything staged.
type correctionContext struct {
	shared *toolContext
	task   scopedTask
	// The user sent the reply at this instant, so the correction is their edit of
	// that moment: it overwrites what was there before and loses to anything they
	// changed afterwards.
	replyAt  time.Time
	entries  []*plannedEntry
	taskFood []string
	// Staged changes of foods, by id.
	foodPatches *js.Object
	foodRows    map[string]*js.Object
	usedOutside map[string]bool
	recipes     map[string]*recipeView
	// Per correction, not per plan: a reload after a failed save keeps them.
	// entryChanges counts staged changes; stagedFoods holds every distinct food
	// create_food staged.
	entryChanges int
	stagedFoods  map[string]bool
}

func newCorrectionContext(task scopedTask, shared *toolContext, replyAt time.Time) *correctionContext {
	shared.provisionalNote = stagedFoodNote
	return &correctionContext{shared: shared, task: task, replyAt: replyAt, stagedFoods: map[string]bool{}}
}

func sameFields(a, b *js.Object) bool {
	return !slices.ContainsFunc(fieldKeys, func(key string) bool { return a.Get(key) != b.Get(key) })
}

// load loads (or reloads) what the correction works on, discarding anything
// staged.
func (c *correctionContext) load(ctx context.Context) error {
	rows, err := listTaskEntries(ctx, app.DB(), c.task)
	if err != nil {
		return err
	}
	taskFoods, err := listTaskFoodIDs(ctx, app.DB(), c.task.id, c.task.userID)
	if err != nil {
		return err
	}
	entries := make([]*plannedEntry, len(rows))
	for i, row := range rows {
		o, err := jsonObject(row)
		if err != nil {
			return err
		}
		fields := pick(o, fieldKeys)
		entries[i] = &plannedEntry{id: row.ID, base: fields, fields: fields.Clone()}
	}
	c.entries, c.taskFood = entries, taskFoods
	c.foodPatches = js.NewObject()
	c.foodRows = map[string]*js.Object{}
	c.usedOutside = map[string]bool{}
	c.recipes = map[string]*recipeView{}
	c.shared.foods = js.NewObject()
	c.shared.createdFoods = map[string]*js.Object{}
	return nil
}

// exceedsFoodCap says whether a create_food call would stage one food more than
// the correction may.
func (c *correctionContext) exceedsFoodCap(input any, limit int) bool {
	key, ok := createFoodKey(input)
	return ok && !c.stagedFoods[key] && len(c.stagedFoods) >= limit
}

func (c *correctionContext) baseEntryIDs() []string {
	var ids []string
	for _, entry := range c.entries {
		if entry.base != nil {
			ids = append(ids, entry.id)
		}
	}
	return ids
}

func (c *correctionContext) loadFood(ctx context.Context, foodID string) (*js.Object, error) {
	if row, ok := c.foodRows[foodID]; ok {
		return row, nil
	}
	food, err := foods.Get(ctx, c.task.userID, foodID)
	if err != nil {
		return nil, err
	}
	var row *js.Object
	if food != nil {
		if row, err = jsonObject(food); err != nil {
			return nil, err
		}
	}
	c.foodRows[foodID] = row
	return row, nil
}

func (c *correctionContext) usedOutsideTask(ctx context.Context, foodID string) (bool, error) {
	if used, ok := c.usedOutside[foodID]; ok {
		return used, nil
	}
	used, err := isFoodUsedOutsideTask(ctx, app.DB(), c.task.userID, foodID, c.baseEntryIDs())
	if err != nil {
		return false, err
	}
	c.usedOutside[foodID] = used
	return used, nil
}

func (c *correctionContext) loadRecipe(ctx context.Context, recipeID string) (*recipeView, error) {
	if view, ok := c.recipes[recipeID]; ok {
		return view, nil
	}
	recipe, err := foods.GetRecipe(ctx, c.task.userID, recipeID)
	if err != nil {
		return nil, err
	}
	var view *recipeView
	if recipe != nil {
		o, err := jsonObject(recipe)
		if err != nil {
			return nil, err
		}
		name, _ := js.ToString(o.Get("name"))
		view = &recipeView{name: name, totalServings: num(o.Get("totalServings")), perServing: map[string]float64{}}
		for _, key := range macroKeys {
			view.perServing[key] = perServing(o.Get(key), view.totalServings)
		}
	}
	c.recipes[recipeID] = view
	return view, nil
}

func (c *correctionContext) currentFood(ctx context.Context, foodID string) (*js.Object, error) {
	if staged := object(c.shared.foods.Get(foodID)); staged != nil {
		return staged, nil
	}
	row, err := c.loadFood(ctx, foodID)
	if err != nil || row == nil {
		return nil, err
	}
	return row.Clone().Assign(object(c.foodPatches.Get(foodID))), nil
}

func (c *correctionContext) describeFood(ctx context.Context, foodID string) (*js.Object, error) {
	food, err := c.currentFood(ctx, foodID)
	if err != nil || food == nil {
		return nil, err
	}
	staged := c.shared.foods.Has(foodID)
	createdByThisTask := staged || slices.Contains(c.taskFood, foodID)
	usedOutside := false
	if createdByThisTask && !staged {
		if usedOutside, err = c.usedOutsideTask(ctx, foodID); err != nil {
			return nil, err
		}
	}
	values := js.NewObject()
	for _, key := range nutrients.AllKeys {
		if n, ok := food.Get(key).(float64); ok {
			values.Set(key, round2(n))
		}
	}
	var ingredients any
	if text, ok := food.Get("ingredientsText").(string); ok {
		if text != "" && js.Len(text) > 300 {
			text = js.Slice(text, 0, 300) + "…"
		}
		ingredients = text
	}
	out := js.NewObject("foodId", foodID)
	copyKey := func(key string) {
		if value, ok := food.Lookup(key); ok {
			out.Set(key, value)
		}
	}
	copyKey("name")
	out.Set("brand", orNull(food.Get("brand")))
	copyKey("servingSize")
	copyKey("servingUnit")
	out.Set("barcode", orNull(food.Get("barcode")))
	for _, key := range macroKeys {
		copyKey(key)
	}
	out.Set("nutrients", values).Set("ingredientsText", ingredients).Set("createdByThisTask", createdByThisTask)
	if staged {
		out.Set("notSavedYet", true)
	}
	if createdByThisTask && !staged {
		out.Set("usedOutsideThisTask", usedOutside)
	}
	out.Set("canChange", createdByThisTask && !usedOutside)
	if c.foodPatches.Has(foodID) {
		out.Set("changed", true)
	}
	return out, nil
}

func (c *correctionContext) describeEntry(ctx context.Context, entry *plannedEntry) (*js.Object, error) {
	fields := entry.fields
	foodID, recipeID := str(fields.Get("foodId")), str(fields.Get("recipeId"))
	var food *js.Object
	var recipe *recipeView
	var err error
	if foodID != "" {
		if food, err = c.currentFood(ctx, foodID); err != nil {
			return nil, err
		}
	}
	if recipeID != "" {
		if recipe, err = c.loadRecipe(ctx, recipeID); err != nil {
			return nil, err
		}
	}
	totals := js.NewObject()
	for i, key := range macroKeys {
		var per float64
		switch {
		case food != nil:
			per = num(food.Get(key))
		case recipe != nil:
			per = recipe.perServing[key]
		default:
			per = num(fields.Get(quickKeys[i+1]))
		}
		totals.Set(key, round2(per*num(fields.Get("servings"))))
	}
	status := "added"
	if entry.base != nil {
		status = when(sameFields(entry.fields, entry.base), "unchanged", "changed")
	}
	name := "entry"
	if quick, ok := fields.Get("quickName").(string); ok {
		name = quick
	} else if food != nil && !js.IsNullish(food.Get("name")) {
		name, _ = js.ToString(food.Get("name"))
	} else if recipe != nil {
		name = recipe.name
	}
	at, _ := js.ParseDate(str(fields.Get("eatenAt")))
	eatenAt, err := OffsetString(at, c.shared.timeZone)
	if err != nil {
		return nil, err
	}
	out := js.NewObject("entryId", entry.id, "status", status, "name", name, "mealType", fields.Get("mealType"),
		"eatenAt", eatenAt, "servings", fields.Get("servings"), "foodId", fields.Get("foodId"), "recipeId", fields.Get("recipeId"))
	if recipe != nil {
		out.Set("recipeTotalServings", recipe.totalServings)
	}
	if foodID == "" && recipeID == "" {
		quick := js.NewObject()
		for _, key := range quickKeys {
			quick.Set(key, fields.Get(key))
		}
		out.Set("quick", quick)
	}
	return out.Set("totals", totals), nil
}

// render is renderState: the meal as get_task_entries and the first prompt show
// it, with the staged changes applied.
func (c *correctionContext) render(ctx context.Context) (*js.Object, error) {
	var foodIDs []string
	add := func(id string) {
		if id != "" && !slices.Contains(foodIDs, id) {
			foodIDs = append(foodIDs, id)
		}
	}
	for _, entry := range c.entries {
		if !entry.deleted {
			add(str(entry.fields.Get("foodId")))
		}
	}
	for _, id := range c.taskFood {
		add(id)
	}
	for _, id := range c.shared.foods.Keys() {
		add(id)
	}
	entries, described, removed := []any{}, []any{}, []any{}
	for _, entry := range c.entries {
		if entry.deleted {
			removed = append(removed, entry.id)
			continue
		}
		out, err := c.describeEntry(ctx, entry)
		if err != nil {
			return nil, err
		}
		entries = append(entries, out)
	}
	for _, id := range foodIDs {
		out, err := c.describeFood(ctx, id)
		if err != nil {
			return nil, err
		}
		if out != nil {
			described = append(described, out)
		}
	}
	state := js.NewObject("entries", entries, "foods", described)
	if len(removed) > 0 {
		state.Set("removedEntryIds", removed)
	}
	return state, nil
}

func (c *correctionContext) entry(id string) *plannedEntry {
	for _, entry := range c.entries {
		if entry.id == id {
			return entry
		}
	}
	return nil
}

func (c *correctionContext) remove(id string) {
	c.entries = slices.DeleteFunc(c.entries, func(entry *plannedEntry) bool { return entry.id == id })
}

func (c *correctionContext) liveEntry(id string) (*plannedEntry, error) {
	entry := c.entry(id)
	if entry == nil || entry.deleted {
		return nil, refuse(notInTask)
	}
	return entry, nil
}

func (c *correctionContext) staged(ctx context.Context, entry *plannedEntry) (*js.Object, error) {
	described, err := c.describeEntry(ctx, entry)
	if err != nil {
		return nil, err
	}
	return js.NewObject("entryId", entry.id, "staged", true, "entry", described), nil
}

func withoutNulls(o *js.Object) *js.Object {
	out := js.NewObject()
	o.Each(func(key string, value any) {
		if value != nil && !js.IsUndefined(value) {
			out.Set(key, value)
		}
	})
	return out
}

func entryPayload(fields *js.Object) *js.Object { return withoutNulls(pick(fields, fieldKeys)) }

func (c *correctionContext) stageEntryUpdate(ctx context.Context, input *js.Object) (*js.Object, error) {
	entry, err := c.liveEntry(str(input.Get("entryId")))
	if err != nil {
		return nil, err
	}
	next := entry.fields.Clone()
	if foodID := str(input.Get("foodId")); foodID != "" {
		if str(next.Get("recipeId")) != "" {
			return nil, refuse("This entry logs a recipe. To log a food instead, delete the entry and add the food with log_food.")
		}
		food, err := c.currentFood(ctx, foodID)
		if err != nil {
			return nil, err
		}
		if food == nil {
			return nil, refuse("Food not found")
		}
		next.Set("foodId", foodID)
		for _, key := range quickKeys {
			next.Set(key, nil)
		}
	}
	var quick []string
	for _, key := range quickKeys {
		if !js.IsNullish(input.Get(key)) {
			quick = append(quick, key)
		}
	}
	if len(quick) > 0 {
		if str(next.Get("foodId")) != "" || str(next.Get("recipeId")) != "" {
			return nil, refuse("Quick values only apply to a quick entry. Switch the entry to another food with foodId, or delete it and log a quick entry.")
		}
		for _, key := range quick {
			next.Set(key, input.Get(key))
		}
	}
	if servings := input.Get("servings"); !js.IsNullish(servings) {
		next.Set("servings", servings)
	}
	if asked := str(input.Get("mealType")); asked != "" {
		mealType := meals.Normalize(asked)
		valid, err := foods.ValidateMealType(ctx, c.task.userID, mealType, nil)
		if err != nil {
			return nil, err
		}
		if !valid {
			return nil, refuse("Invalid meal type: " + mealType)
		}
		next.Set("mealType", mealType)
	}
	if asked := str(input.Get("eatenAt")); asked != "" {
		untimed := *c.shared
		untimed.task.eatenAt = nil
		eatenAt, err := resolveEatenAt(ctx, &untimed, str(next.Get("mealType")), &asked)
		if err != nil {
			return nil, err
		}
		next.Set("eatenAt", eatenAt)
	}
	if sameFields(next, entry.fields) {
		return nil, refuse("Nothing to change: pass at least one new value.")
	}
	if _, err := parseSchema("entryCreateSchema", entryPayload(next).Set("date", c.task.date)); err != nil {
		return nil, err
	}
	entry.fields = next
	return c.staged(ctx, entry)
}

func (c *correctionContext) stageEntryAdd(ctx context.Context, input any) (*js.Object, error) {
	args, err := parseSchema("correction:log_food", input)
	if err != nil {
		return nil, err
	}
	log, err := prepareLog(ctx, args, c.shared)
	if err != nil {
		return nil, err
	}
	fields := js.NewObject()
	for _, key := range fieldKeys {
		if key == "eatenAt" {
			fields.Set(key, log.eatenAt)
		} else {
			fields.Set(key, orNull(log.parsed.Get(key)))
		}
	}
	entry := &plannedEntry{id: auth.NewUUID(), fields: fields}
	c.entries = append(c.entries, entry)
	return c.staged(ctx, entry)
}

func (c *correctionContext) stageEntryDelete(input *js.Object) (*js.Object, error) {
	entry, err := c.liveEntry(str(input.Get("entryId")))
	if err != nil {
		return nil, err
	}
	if entry.base != nil {
		entry.deleted = true
	} else {
		c.remove(entry.id)
	}
	return js.NewObject("entryId", entry.id, "staged", true, "removed", true), nil
}

func (c *correctionContext) stageFoodUpdate(ctx context.Context, input *js.Object) (*js.Object, error) {
	foodID := str(input.Get("foodId"))
	patch := withoutNulls(input)
	patch.Delete("foodId")
	patch.Delete("nutrients")
	var droppedZeros []any
	var droppedNames []string
	list, _ := input.Get("nutrients").([]any)
	for _, raw := range list {
		entry := object(raw)
		key := str(entry.Get("nutrient"))
		if amount, ok := entry.Get("amount").(float64); ok && nutrients.IsUnreliableZero(key, amount) {
			droppedZeros, droppedNames = append(droppedZeros, key), append(droppedNames, key)
		} else {
			patch.Set(key, entry.Get("amount"))
		}
	}
	if patch.Len() == 0 {
		if len(droppedZeros) > 0 {
			return nil, refuse("Nothing to change: a 0 for a vitamin or mineral means nobody entered a value, so " +
				strings.Join(droppedNames, ", ") + " stay as they are. Pass null to clear a value.")
		}
		return nil, refuse("Nothing to change: pass at least one new value.")
	}
	answer := func() (*js.Object, error) {
		food, err := c.describeFood(ctx, foodID)
		if err != nil {
			return nil, err
		}
		var described any
		if food != nil {
			described = food
		}
		out := js.NewObject("foodId", foodID, "staged", true, "food", described)
		if len(droppedZeros) > 0 {
			out.Set("droppedZeros", droppedZeros)
		}
		return out, nil
	}

	if staged := object(c.shared.foods.Get(foodID)); staged != nil {
		parsed, err := parseSchema("foodCreateSchema", withoutNulls(staged.Clone().Assign(patch)))
		if err != nil {
			return nil, err
		}
		c.shared.foods.Set(foodID, parsed)
		return answer()
	}

	if !slices.Contains(c.taskFood, foodID) {
		return nil, refuse(notTaskFood)
	}
	used, err := c.usedOutsideTask(ctx, foodID)
	if err != nil {
		return nil, err
	}
	if used {
		return nil, refuse(sharedFood)
	}
	parsed, err := parseSchema("foodUpdateSchema", patch)
	if err != nil {
		return nil, err
	}
	merged := js.NewObject().Assign(object(c.foodPatches.Get(foodID)), parsed)
	c.foodPatches.Set(foodID, merged)
	return answer()
}

func entryChanges(base, next *js.Object) *js.Object {
	out := js.NewObject()
	for _, key := range fieldKeys {
		if key != "recipeId" && next.Get(key) != base.Get(key) {
			out.Set(key, next.Get(key))
		}
	}
	return out
}

// applyConflict: something changed between staging and saving; nothing was saved.
type applyConflict struct{ message string }

func (e *applyConflict) Error() string { return e.message }

// entriesGone: entries the plan changes were deleted by the user meanwhile.
type entriesGone struct{ ids []string }

func (e *entriesGone) Error() string { return "Entries were deleted" }

// errTaskChanged is CorrectionTaskChangedError: the task is no longer one a
// correction may change.
var errTaskChanged = errors.New("The task is no longer completed")

func conflictFrom(err error) error {
	var invalid *zod.Error
	if errors.As(err, &invalid) {
		return &applyConflict{invalid.Message()}
	}
	var refused *api.Error
	if errors.As(err, &refused) && refused.Status < 500 {
		return &applyConflict{refused.Message}
	}
	return err
}

func entryExists(ctx context.Context, q db.Q, userID, entryID string) (bool, error) {
	id, err := db.One[string](ctx, q, db.F("select id from food_entries where id = ? and user_id = ?", entryID, userID))
	return id != nil, err
}

// apply saves every staged change, the answer and the end of the run in one
// fenced transaction: either the user sees the corrected meal with the answer
// that explains it, or nothing changed at all.
func (c *correctionContext) apply(ctx context.Context, message string) error {
	userID := c.task.userID
	var created []createdFood
	outcome := "answered"
	err := withFence(ctx, c.shared.fence, func(tx *db.Tx) error {
		task, err := db.One[struct {
			Status          string    `db:"status"`
			CreatedEntryIDs *[]string `db:"created_entry_ids"`
		}](ctx, tx, db.F("select status, created_entry_ids from ai_tasks where id = ? and user_id = ?", c.task.id, userID))
		if err != nil {
			return err
		}
		if task == nil || task.Status != "completed" {
			return errTaskChanged
		}
		var createdEntryIDs []string
		if task.CreatedEntryIDs != nil {
			createdEntryIDs = *task.CreatedEntryIDs
		}

		var live, changed, added, removed []*plannedEntry
		for _, entry := range c.entries {
			if entry.deleted {
				if entry.base != nil {
					removed = append(removed, entry)
				}
				continue
			}
			live = append(live, entry)
			switch {
			case entry.base == nil:
				added = append(added, entry)
			case !sameFields(entry.fields, entry.base):
				changed = append(changed, entry)
			}
		}

		// The scope again, under the task lock. An entry that still exists but is
		// no longer the task's is the user's now; one that no longer exists is
		// already removed, which only matters for a change.
		current := c.task
		current.createdEntryIDs = createdEntryIDs
		rows, err := listTaskEntries(ctx, tx, current)
		if err != nil {
			return err
		}
		var scope []string
		for _, row := range rows {
			scope = append(scope, row.ID)
		}
		vanished := map[string]bool{}
		for _, entry := range append(slices.Clone(changed), removed...) {
			if slices.Contains(scope, entry.id) {
				continue
			}
			exists, err := entryExists(ctx, tx, userID, entry.id)
			if err != nil {
				return err
			}
			if exists {
				return &applyConflict{"An entry you changed or removed was moved to another day or out of this meal after the user wrote."}
			}
			vanished[entry.id] = true
		}
		var gone []string
		for _, entry := range changed {
			if vanished[entry.id] {
				gone = append(gone, entry.id)
			}
		}
		if len(gone) > 0 {
			return &entriesGone{gone}
		}

		savedIDs := map[string]string{}
		for _, stagedID := range c.shared.foods.Keys() {
			if !slices.ContainsFunc(live, func(e *plannedEntry) bool { return str(e.fields.Get("foodId")) == stagedID }) {
				continue
			}
			data := object(c.shared.foods.Get(stagedID))
			if barcode := str(data.Get("barcode")); barcode != "" {
				existing, err := foods.FindByBarcode(ctx, userID, barcode, tx)
				if err != nil {
					return err
				}
				if existing != nil {
					savedIDs[stagedID] = existing.ID
					continue
				}
			}
			food, err := foods.Create(ctx, userID, data, tx, &c.replyAt)
			if err != nil {
				return conflictFrom(err)
			}
			savedIDs[stagedID] = food.ID
			created = append(created, createdFood{food.ID, food.Barcode})
		}
		ids := make([]string, len(created))
		for i, food := range created {
			ids[i] = food.id
		}
		if err := recordTaskFoods(ctx, tx, c.task.id, ids); err != nil {
			return err
		}

		if c.foodPatches.Len() > 0 {
			owned, err := listTaskFoodIDs(ctx, tx, c.task.id, userID)
			if err != nil {
				return err
			}
			for _, foodID := range c.foodPatches.Keys() {
				if !slices.Contains(owned, foodID) {
					return &applyConflict{"A food you changed was deleted after the user wrote."}
				}
				used, err := isFoodUsedOutsideTask(ctx, tx, userID, foodID, scope)
				if err != nil {
					return err
				}
				if used {
					return &applyConflict{"A food you changed is now also used outside this meal, so it is the user’s like any other food."}
				}
				updated, err := foods.Update(ctx, userID, foodID, c.foodPatches.Get(foodID), &c.replyAt, foods.ServerWrite{Tx: tx})
				if err != nil {
					return conflictFrom(err)
				}
				if updated == nil {
					return &applyConflict{"The user edited a food you changed after they wrote, and their edit stands."}
				}
			}
		}

		saved := func(fields *js.Object) *js.Object {
			out := fields.Clone()
			if id, ok := savedIDs[str(out.Get("foodId"))]; ok {
				out.Set("foodId", id)
			}
			return out
		}
		for _, entry := range removed {
			if vanished[entry.id] {
				continue
			}
			deleted, err := foods.DeleteEntry(ctx, userID, entry.id, &c.replyAt, tx)
			if err != nil {
				return err
			}
			if deleted != nil {
				continue
			}
			exists, err := entryExists(ctx, tx, userID, entry.id)
			if err != nil {
				return err
			}
			if exists {
				return &applyConflict{"The user edited an entry you removed after they wrote, and their edit stands."}
			}
		}
		for _, entry := range changed {
			result, err := foods.UpdateEntry(ctx, userID, entry.id, entryChanges(entry.base, saved(entry.fields)), &c.replyAt, tx)
			if err != nil {
				return conflictFrom(err)
			}
			if result != nil {
				continue
			}
			exists, err := entryExists(ctx, tx, userID, entry.id)
			if err != nil {
				return err
			}
			if !exists {
				return &entriesGone{[]string{entry.id}}
			}
			return &applyConflict{"The user edited an entry you changed after they wrote, and their edit stands."}
		}
		for _, entry := range added {
			payload := entryPayload(saved(entry.fields)).Set("date", c.task.date)
			if _, err := foods.CreateEntry(ctx, userID, payload, &c.replyAt, foods.EntryInternal{ID: entry.id, Tx: tx}); err != nil {
				return conflictFrom(err)
			}
		}

		if len(added)+len(removed) > 0 {
			entryIDs := []string{}
			keep := func(id string) {
				if !slices.Contains(entryIDs, id) {
					entryIDs = append(entryIDs, id)
				}
			}
			for _, id := range createdEntryIDs {
				if !slices.ContainsFunc(removed, func(e *plannedEntry) bool { return e.id == id }) {
					keep(id)
				}
			}
			for _, entry := range added {
				keep(entry.id)
			}
			if _, err := db.Exec(ctx, tx, db.F("update ai_tasks set ? where id = ? and user_id = ?",
				db.UpdateSet(db.AITasks, js.NewObject("createdEntryIds", entryIDs)), c.task.id, userID)); err != nil {
				return err
			}
		}
		if len(changed)+len(added)+len(removed)+c.foodPatches.Len() > 0 {
			outcome = "changed"
		}
		if err := addAssistantMessage(ctx, tx, c.task.id, userID, message, outcome); err != nil {
			return err
		}
		return transitionCorrection(ctx, tx, c.shared.fence, js.NewObject("state", "succeeded", "failureCode", nil, "failureDetail", nil))
	})
	if err != nil {
		return err
	}
	addOpenFoodFactsDetail(ctx, userID, created)
	if outcome == "changed" {
		widgets.Notify(userID, "")
	}
	return nil
}

func ok(value any, limit int) toolResult {
	content := string(js.Stringify(value))
	if js.Len(content) > limit {
		content = js.Slice(content, 0, limit)
	}
	return toolResult{content: content}
}

func (c *correctionContext) execute(ctx context.Context, name string, input any) (toolResult, error) {
	var none toolResult
	if name == "log_food" {
		out, err := c.stageEntryAdd(ctx, input)
		if err != nil {
			return none, err
		}
		c.entryChanges++
		return ok(out, toolResultMaxChars), nil
	}
	switch name {
	case "get_task_entries", "update_entry", "delete_entry", "update_food", "reply_to_user":
	default:
		return none, refuse("Unknown tool: " + name)
	}
	args, err := parseSchema("correction:"+name, input)
	if err != nil {
		return none, err
	}
	var out *js.Object
	switch name {
	case "get_task_entries":
		if out, err = c.render(ctx); err != nil {
			return none, err
		}
		return ok(out, stateMaxChars), nil
	case "update_entry":
		out, err = c.stageEntryUpdate(ctx, args)
	case "delete_entry":
		out, err = c.stageEntryDelete(args)
	case "update_food":
		out, err = c.stageFoodUpdate(ctx, args)
		if err != nil {
			return none, err
		}
		return ok(out, toolResultMaxChars), nil
	case "reply_to_user":
		return c.reply(ctx, str(args.Get("message")))
	}
	if err != nil {
		return none, err
	}
	c.entryChanges++
	return ok(out, toolResultMaxChars), nil
}

func (c *correctionContext) reply(ctx context.Context, message string) (toolResult, error) {
	err := c.apply(ctx, message)
	var gone *entriesGone
	var conflict *applyConflict
	switch {
	case errors.As(err, &gone):
		for _, id := range gone.ids {
			c.remove(id)
		}
		return failure("Nothing was saved yet: the user deleted entries you changed (" + strings.Join(gone.ids, ", ") +
			") after they wrote, so those changes were dropped from your plan. Everything else you staged is still staged. Check get_task_entries, then call reply_to_user again with an answer that matches."), nil
	case errors.As(err, &conflict):
		if err := c.load(ctx); err != nil {
			return toolResult{}, err
		}
		return failure("Nothing was saved: " + conflict.message + " Your staged changes were discarded and the meal was reloaded as it is now. Call get_task_entries, then stage your changes again or reply without them."), nil
	case err != nil:
		return toolResult{}, err
	}
	return toolResult{content: `{"success":true}`, done: true}, nil
}

func (c *correctionContext) runTool(ctx context.Context, name string, input any) (toolResult, error) {
	if slices.Contains(sharedTools, name) {
		result, err := runSharedTool(ctx, name, input, c.shared)
		if err == nil && name == "create_food" && !result.isError {
			if key, valid := createFoodKey(input); valid {
				c.stagedFoods[key] = true
			}
		}
		return result, err
	}
	result, err := c.execute(ctx, name, input)
	if err != nil {
		return toolErrorResult(err, c.shared.signal)
	}
	return result, nil
}
