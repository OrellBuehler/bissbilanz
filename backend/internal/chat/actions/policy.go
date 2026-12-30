package actions

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// The kinds of a ChatToolPolicy.
const (
	Excluded = "excluded"
	Read     = "read"
	Write    = "write"
	Confirm  = "confirm"
)

// Policy is a ChatToolPolicy.
type Policy struct {
	Kind string
	// Reason says why an excluded tool is never offered.
	Reason string
	// ReadsEntryBefore asks for the date of input.entryId before the call runs.
	ReadsEntryBefore bool
	// Approval is what the user has to have approved for good to skip the
	// confirmation of this tool.
	Approval Approval

	changes     func(context.Context, ChangeContext) ([]Change, error)
	confirmWhen func(context.Context, *js.Object, ConfirmLookup) (bool, error)
}

// ChangeLookup is ChangeLookup. The id is a value of the input or of the result,
// possibly js.Undef.
type ChangeLookup struct {
	Today     func(ctx context.Context) (string, error)
	EntryDate func(ctx context.Context, id any) (*string, error)
}

// ChangeContext is ChangeContext.
type ChangeContext struct {
	Input *js.Object
	// Result is the structured result of the tool, nil without one.
	Result          *js.Object
	EntryDateBefore *string
	Lookup          ChangeLookup
}

// PreferenceLists are the lists an update_preferences call replaces, as they are
// now; the last one holds the keys of the custom reference values.
type PreferenceLists struct {
	VisibleNutrients         []string
	PinnedInsights           []string
	CustomNutrientReferences []string
}

// ConfirmLookup is ConfirmLookup. Ids and dates are values of the input, possibly
// js.Undef; table is "foods" or "recipes". LoadDayDetails, LoadAssistantLabels
// and LoadPreferenceLists serve the last three.
type ConfirmLookup struct {
	// FoodInUse says whether diary entries count the food: logged directly, as a
	// supplement log, or as an ingredient of a logged recipe.
	FoodInUse        func(ctx context.Context, id any) (bool, error)
	RecipeHasEntries func(ctx context.Context, id any) (bool, error)
	PhotoOf          func(ctx context.Context, table string, id any) (*string, error)
	// DayProperties is nil without stored details.
	DayProperties   func(ctx context.Context, date any) (*js.Object, error)
	AssistantLabels func(ctx context.Context, table string, id any) ([]string, error)
	PreferenceLists func(ctx context.Context) (PreferenceLists, error)
}

// Changes is policy.changes of a write or confirm policy.
func (p *Policy) Changes(ctx context.Context, c ChangeContext) ([]Change, error) {
	return p.changes(ctx, c)
}

// ToolPolicy is chatToolPolicy, nil for a tool without one.
func ToolPolicy(name string) *Policy { return policies[name] }

// NeedsConfirmation is needsConfirmation: confirm tools always, writes when the
// input makes them irreversible or carries a force flag.
func NeedsConfirmation(ctx context.Context, policy *Policy, input *js.Object, lookup ConfirmLookup) (bool, error) {
	switch {
	case policy.Kind == Confirm:
		return true, nil
	case policy.Kind != Write:
		return false, nil
	case input.Get("force") == true:
		return true, nil
	case policy.confirmWhen != nil:
		return policy.confirmWhen(ctx, input, lookup)
	}
	return false, nil
}

// PossibleChanges is possibleChanges: the domains a write may have touched when
// its outcome is unknown, without scope.
func PossibleChanges(name string, input *js.Object) []Change {
	domains := []Change{}
	policy := ToolPolicy(name)
	if policy == nil || (policy.Kind != Write && policy.Kind != Confirm) {
		return domains
	}
	// These lookups know nothing, so nothing can fail.
	changes, _ := policy.changes(context.Background(), ChangeContext{Input: input, Lookup: ChangeLookup{
		Today:     func(context.Context) (string, error) { return "", nil },
		EntryDate: func(context.Context, any) (*string, error) { return nil, nil },
	}})
	for _, item := range changes {
		domains = append(domains, js.NewObject("domain", item.Get("domain")))
	}
	return domains
}

// foodNutritionFields are the fields of a food that change what its diary
// entries count.
var foodNutritionFields = append([]string{
	"servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber", "imageUrl",
}, nutrients.AllKeys...)

// dayDetailFields are the day details a set_day_properties call can clear.
var dayDetailFields = []string{"notes", "waterMl", "activityCalories", "activityNote"}

// preferenceListKeys are PREFERENCE_LISTS: replacing one that drops an item asks
// first; the custom reference values are a map replaced as a whole.
var preferenceListKeys = []string{"visibleNutrients", "pinnedInsights", "customNutrientReferences"}

func (l PreferenceLists) of(key string) []string {
	switch key {
	case "visibleNutrients":
		return l.VisibleNutrients
	case "pinnedInsights":
		return l.PinnedInsights
	}
	return l.CustomNutrientReferences
}

func has(input *js.Object, keys ...string) bool {
	return slices.ContainsFunc(keys, func(k string) bool { return !js.IsUndefined(input.Get(k)) })
}

func str(v any) any {
	if s, ok := v.(string); ok {
		return s
	}
	return nil
}

func stringsOf(v any) []any {
	out := []any{}
	list, _ := v.([]any)
	for _, item := range list {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

// isCleared says that a value is gone after the call.
func isCleared(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return x == ""
	case []any:
		return len(x) == 0
	}
	return false
}

func holdsValue(v any) bool { return !js.IsUndefined(v) && !isCleared(v) }

// replacedPreferenceItems is what a preference list holds after the call; false
// when the value does not replace it.
func replacedPreferenceItems(key string, value any) ([]any, bool) {
	if list, ok := value.([]any); ok {
		return list, true
	}
	if key != "customNutrientReferences" {
		return nil, false
	}
	switch x := value.(type) {
	case nil:
		return []any{}, true
	case *js.Object:
		keys := []any{}
		for _, k := range x.Keys() {
			keys = append(keys, k)
		}
		return keys, true
	}
	return nil, false
}

// removed are the current items a replacement leaves out.
func removed(current []string, items []any) []string {
	out := []string{}
	for _, item := range current {
		if !slices.Contains(items, any(item)) {
			out = append(out, item)
		}
	}
	return out
}

func dropsPreferenceItems(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
	given := map[string][]any{}
	for _, key := range preferenceListKeys {
		if items, ok := replacedPreferenceItems(key, input.Get(key)); ok {
			given[key] = items
		}
	}
	if len(given) == 0 {
		return false, nil
	}
	current, err := lookup.PreferenceLists(ctx)
	if err != nil {
		return false, err
	}
	for _, key := range preferenceListKeys {
		if items, ok := given[key]; ok && len(removed(current.of(key), items)) > 0 {
			return true, nil
		}
	}
	return false, nil
}

// removesPhoto says that the call replaces or clears a photo, which deletes the
// current file.
func removesPhoto(ctx context.Context, input *js.Object, lookup ConfirmLookup, table, idKey string) (bool, error) {
	next := input.Get("imageUrl")
	if js.IsUndefined(next) {
		return false, nil
	}
	photo, err := lookup.PhotoOf(ctx, table, input.Get(idKey))
	if err != nil || photo == nil {
		return false, err
	}
	return next != *photo, nil
}

func clearsDayDetails(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
	cleared := []string{}
	for _, field := range dayDetailFields {
		if isCleared(input.Get(field)) {
			cleared = append(cleared, field)
		}
	}
	if len(cleared) == 0 {
		return false, nil
	}
	current, err := lookup.DayProperties(ctx, input.Get("date"))
	if err != nil || current == nil {
		return false, err
	}
	return slices.ContainsFunc(cleared, func(f string) bool { return holdsValue(current.Get(f)) }), nil
}

func clearsLabels(table, idKey string) func(context.Context, *js.Object, ConfirmLookup) (bool, error) {
	return func(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
		if !isCleared(input.Get("labels")) {
			return false, nil
		}
		labels, err := lookup.AssistantLabels(ctx, table, input.Get(idKey))
		return len(labels) > 0, err
	}
}

func createsFoods(input *js.Object) bool {
	list, _ := input.Get("ingredients").([]any)
	return slices.ContainsFunc(list, func(v any) bool {
		ingredient, ok := v.(*js.Object)
		return ok && ingredient.Has("food")
	})
}

// property is value?.key.
func property(value any, key string) any {
	o, _ := value.(*js.Object)
	return o.Get(key)
}

// dateOr is the given date, else the user's today.
func dateOr(ctx context.Context, value any, lookup ChangeLookup) (any, error) {
	if s, ok := value.(string); ok {
		return s, nil
	}
	return lookup.Today(ctx)
}

func entryDate(ctx context.Context, lookup ChangeLookup, id any) (any, error) {
	date, err := lookup.EntryDate(ctx, id)
	if err != nil || date == nil {
		return nil, err
	}
	return *date, nil
}

func optional(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}

func forced(input *js.Object, change Change) []Change {
	if input.Get("force") == true {
		return []Change{change}
	}
	return nil
}

func all(domain string) Change { return newChange(domain, nil, nil) }

func byID(domain string, id any) Change { return newChange(domain, nil, []any{id}) }

func onDate(domain string, date any) Change { return newChange(domain, []any{date}, nil) }

type changesOf = func(context.Context, ChangeContext) ([]Change, error)

// static is a list of changes that needs no lookup.
func static(build func(input, result *js.Object) []Change) changesOf {
	return func(_ context.Context, c ChangeContext) ([]Change, error) {
		return build(c.Input, c.Result), nil
	}
}

func always(domain string) changesOf {
	return static(func(_, _ *js.Object) []Change { return []Change{all(domain)} })
}

// ofInput scopes a domain to the record the input names, ofResult to the one the
// result names.
func ofInput(domain, key string) changesOf {
	return static(func(input, _ *js.Object) []Change { return []Change{byID(domain, str(input.Get(key)))} })
}

func ofResult(domain, key string) changesOf {
	return static(func(_, result *js.Object) []Change { return []Change{byID(domain, str(result.Get(key)))} })
}

// onDay scopes a domain to input[key], or to today without one.
func onDay(domain, key string) changesOf {
	return func(ctx context.Context, c ChangeContext) ([]Change, error) {
		date, err := dateOr(ctx, c.Input.Get(key), c.Lookup)
		if err != nil {
			return nil, err
		}
		return []Change{onDate(domain, date)}, nil
	}
}

func write(changes changesOf) *Policy { return &Policy{Kind: Write, changes: changes} }

func writeWhen(approval Approval, changes changesOf, when func(context.Context, *js.Object, ConfirmLookup) (bool, error)) *Policy {
	return &Policy{Kind: Write, Approval: approval, changes: changes, confirmWhen: when}
}

func confirm(approval Approval, changes changesOf) *Policy {
	return &Policy{Kind: Confirm, Approval: approval, changes: changes}
}

func excluded(reason string) *Policy { return &Policy{Kind: Excluded, Reason: reason} }

const (
	aiTaskQueue = "The AI task queue is processed by its own pipeline (the connected assistant, the iPhone or the Claude worker). Chat neither reads nor resolves queued tasks, so it can never race that processing or log a queued meal twice."
	labelSweep  = "Bulk labelling is a long mechanical sweep over the whole food or recipe database that would exceed a chat run’s iteration cap and budget; it runs through the label_foods MCP prompt instead. Single foods and recipes stay labellable with set_food_labels and set_recipe_labels."
)

var read = &Policy{Kind: Read}

// policies is CHAT_TOOL_POLICY: how the chat treats every MCP tool. read and
// write tools run as soon as the model calls them; confirm tools (destructive,
// bulk or irreversible) wait for the user, unless the user approved their kind for
// good; excluded tools are never offered.
var policies = map[string]*Policy{
	"get_daily_status": read,
	"search_foods":     read,
	"create_food":      write(ofResult("foods", "foodId")),
	"update_food": writeWhen(LibraryChanges,
		static(func(input, _ *js.Object) []Change {
			return []Change{byID("foods", str(input.Get("foodId"))), all("mealPlan")}
		}),
		func(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
			if has(input, foodNutritionFields...) {
				used, err := lookup.FoodInUse(ctx, input.Get("foodId"))
				if err != nil || used {
					return used, err
				}
			}
			return removesPhoto(ctx, input, lookup, "foods", "foodId")
		}),
	"delete_food": confirm(LibraryDeletes, static(func(input, result *js.Object) []Change {
		if result.Get("blocked") == true {
			return []Change{}
		}
		return append([]Change{
			byID("foods", str(input.Get("foodId"))), all("recipes"), all("supplements"), all("mealPlan"),
		}, forced(input, all("entries"))...)
	})),
	"merge_foods": confirm(LibraryDeletes, static(func(input, _ *js.Object) []Change {
		return []Change{
			newChange("foods", nil, append([]any{str(input.Get("keeperId"))}, stringsOf(input.Get("sourceIds"))...)),
			all("entries"), all("recipes"), all("supplements"), all("labels"), all("mealPlan"),
		}
	})),
	"find_duplicate_foods": read,
	"list_recent_foods":    read,
	"create_recipe":        write(ofResult("recipes", "recipeId")),
	"update_recipe": writeWhen(LibraryChanges,
		static(func(input, _ *js.Object) []Change {
			return []Change{byID("recipes", str(input.Get("recipeId"))), all("mealPlan")}
		}),
		func(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
			if has(input, "ingredients", "includeRecipes", "steps") {
				return true, nil
			}
			if has(input, "totalServings", "cookedWeight") {
				logged, err := lookup.RecipeHasEntries(ctx, input.Get("recipeId"))
				if err != nil || logged {
					return logged, err
				}
			}
			return removesPhoto(ctx, input, lookup, "recipes", "recipeId")
		}),
	"delete_recipe": confirm(LibraryDeletes, static(func(input, result *js.Object) []Change {
		if result.Get("blocked") == true {
			return []Change{}
		}
		return append([]Change{byID("recipes", str(input.Get("recipeId"))), all("mealPlan")},
			forced(input, all("entries"))...)
	})),
	"log_food": write(func(ctx context.Context, c ChangeContext) ([]Change, error) {
		date, err := entryDate(ctx, c.Lookup, c.Result.Get("entryId"))
		if err != nil {
			return nil, err
		}
		changes := []Change{onDate("entries", date)}
		if truthy(c.Input.Get("plannedMealId")) {
			changes = append(changes, all("mealPlan"))
		}
		return changes, nil
	}),
	"get_supplement_status": read,
	"log_supplement": write(func(ctx context.Context, c ChangeContext) ([]Change, error) {
		date := str(property(c.Result.Get("logged"), "date"))
		if date == nil {
			var err error
			if date, err = dateOr(ctx, c.Input.Get("date"), c.Lookup); err != nil {
				return nil, err
			}
		}
		return []Change{byID("supplements", str(c.Input.Get("supplementId"))), onDate("entries", date)}, nil
	}),
	"create_supplement": write(static(func(input, result *js.Object) []Change {
		changes := []Change{byID("supplements", str(result.Get("supplementId")))}
		if createsFoods(input) {
			changes = append(changes, all("foods"))
		}
		return changes
	})),
	"list_supplements": read,
	"update_supplement": writeWhen(LibraryChanges,
		static(func(input, _ *js.Object) []Change {
			changes := []Change{byID("supplements", str(input.Get("supplementId")))}
			if createsFoods(input) {
				changes = append(changes, all("foods"))
			}
			return changes
		}),
		func(_ context.Context, input *js.Object, _ ConfirmLookup) (bool, error) {
			return has(input, "ingredients"), nil
		}),
	"delete_supplement": confirm(LibraryDeletes, ofInput("supplements", "supplementId")),
	"unlog_supplement": confirm(DiaryDeletes, func(ctx context.Context, c ChangeContext) ([]Change, error) {
		supplement := byID("supplements", str(c.Input.Get("supplementId")))
		date, err := dateOr(ctx, c.Input.Get("date"), c.Lookup)
		if err != nil {
			return nil, err
		}
		return []Change{supplement, onDate("entries", date)}, nil
	}),
	"list_entries": read,
	"update_entry": {Kind: Write, ReadsEntryBefore: true, changes: func(ctx context.Context, c ChangeContext) ([]Change, error) {
		date, err := entryDate(ctx, c.Lookup, c.Input.Get("entryId"))
		if err != nil {
			return nil, err
		}
		return []Change{newChange("entries", []any{optional(c.EntryDateBefore), date}, nil)}, nil
	}},
	"delete_entry": {Kind: Confirm, Approval: DiaryDeletes, ReadsEntryBefore: true, changes: func(_ context.Context, c ChangeContext) ([]Change, error) {
		return []Change{onDate("entries", optional(c.EntryDateBefore)), all("mealPlan")}, nil
	}},
	"get_goals":                  read,
	"update_goals":               write(always("goals")),
	"list_recipes":               read,
	"get_recipe":                 read,
	"get_food":                   read,
	"list_favorites":             read,
	"log_weight":                 write(static(func(_, result *js.Object) []Change { return []Change{onDate("weight", str(result.Get("date")))} })),
	"update_weight":              write(ofInput("weight", "weightId")),
	"delete_weight":              confirm(DiaryDeletes, ofInput("weight", "weightId")),
	"get_weight":                 read,
	"get_weekly_stats":           read,
	"get_monthly_stats":          read,
	"get_daily_breakdown":        read,
	"get_meal_breakdown":         read,
	"get_top_foods":              read,
	"get_streaks":                read,
	"get_maintenance_calories":   read,
	"copy_entries":               confirm(BulkChanges, onDay("entries", "toDate")),
	"find_food_by_barcode":       read,
	"search_openfoodfacts":       read,
	"log_sleep":                  write(onDay("sleep", "date")),
	"get_sleep":                  read,
	"update_sleep":               write(ofInput("sleep", "id")),
	"delete_sleep":               confirm(DiaryDeletes, ofInput("sleep", "id")),
	"get_food_diversity":         read,
	"get_meal_timing":            read,
	"get_sleep_food_correlation": read,
	"get_weight_food_series":     read,
	"get_extended_nutrients":     read,
	"get_daily_nutrients":        read,
	"get_nutrient_gaps":          read,
	"find_nutrient_sources":      read,
	"get_eating_patterns":        read,
	"get_meal_plan_context":      read,
	"list_meal_types":            read,
	"get_supplement_history":     read,
	"get_day_properties":         read,
	"set_day_properties": writeWhen(DiaryDeletes,
		static(func(input, _ *js.Object) []Change {
			return []Change{onDate("dayProperties", str(input.Get("date")))}
		}), clearsDayDetails),
	"delete_day_properties": confirm(DiaryDeletes, static(func(input, _ *js.Object) []Change {
		return []Change{onDate("dayProperties", str(input.Get("date")))}
	})),
	"get_calendar_stats":   read,
	"list_unlabeled_foods": excluded(labelSweep),
	"list_labels":          read,
	"set_food_labels": writeWhen(LibraryChanges,
		static(func(input, _ *js.Object) []Change {
			return []Change{all("labels"), byID("foods", str(input.Get("foodId")))}
		}), clearsLabels("foods", "foodId")),
	"set_food_labels_batch":  excluded(labelSweep),
	"list_unlabeled_recipes": excluded(labelSweep),
	"set_recipe_labels": writeWhen(LibraryChanges,
		static(func(input, _ *js.Object) []Change {
			return []Change{all("labels"), byID("recipes", str(input.Get("recipeId")))}
		}), clearsLabels("recipes", "recipeId")),
	"set_recipe_labels_batch": excluded(labelSweep),
	"list_ai_tasks":           excluded(aiTaskQueue),
	"get_ai_task":             excluded(aiTaskQueue),
	"complete_ai_task":        excluded(aiTaskQueue),
	"dismiss_ai_task":         excluded(aiTaskQueue),
	"list_fasts":              read,
	"log_fast":                write(ofResult("fasting", "fastId")),
	"update_fast":             write(ofInput("fasting", "fastId")),
	"delete_fast":             confirm(DiaryDeletes, ofInput("fasting", "fastId")),
	"list_reminders":          read,
	"create_reminder":         write(ofResult("reminders", "reminderId")),
	"update_reminder":         write(ofInput("reminders", "reminderId")),
	"delete_reminder":         confirm(LibraryDeletes, ofInput("reminders", "reminderId")),
	"get_preferences":         read,
	// Replacing the favourite time windows drops every window the call leaves
	// out; replacing the visible nutrients or pinned insights asks when it
	// removes one that is set now. Orders and single settings do not ask.
	"update_preferences": writeWhen(Preferences, always("preferences"),
		func(ctx context.Context, input *js.Object, lookup ConfirmLookup) (bool, error) {
			if has(input, "favoriteMealTimeframes") {
				return true, nil
			}
			return dropsPreferenceItems(ctx, input, lookup)
		}),
	// A new or removed custom meal changes the meal order the preferences report.
	"create_meal_type": write(static(func(_, result *js.Object) []Change {
		return []Change{byID("mealTypes", str(result.Get("mealTypeId"))), all("preferences")}
	})),
	"update_meal_type": write(static(func(input, _ *js.Object) []Change {
		changes := []Change{byID("mealTypes", str(input.Get("mealTypeId")))}
		if has(input, "name") {
			changes = append(changes, all("preferences"), all("reminders"), all("mealPlan"))
		}
		return changes
	})),
	"delete_meal_type": confirm(LibraryDeletes, static(func(input, _ *js.Object) []Change {
		return []Change{byID("mealTypes", str(input.Get("mealTypeId"))), all("preferences")}
	})),
	"get_food_usage":             read,
	"get_recipe_usage":           read,
	"list_food_brands":           read,
	"search_nutrient_database":   read,
	"search_swiss_food_database": read,
	"get_meal_plan":              read,
	"plan_meals": write(static(func(input, _ *js.Object) []Change {
		meals, _ := input.Get("meals").([]any)
		dates := make([]any, len(meals))
		for i, meal := range meals {
			dates[i] = str(property(meal, "date"))
		}
		return []Change{newChange("mealPlan", dates, nil)}
	})),
	// The day a meal was on before is not known, so these leave the plan unscoped.
	"update_planned_meal":  write(always("mealPlan")),
	"delete_planned_meal":  write(always("mealPlan")),
	"get_shopping_list":    read,
	"create_shopping_list": write(always("shopping")),
	"add_shopping_items": write(static(func(_, result *js.Object) []Change {
		items, _ := result.Get("items").([]any)
		ids := make([]any, len(items))
		for i, item := range items {
			ids[i] = str(property(item, "id"))
		}
		return []Change{newChange("shopping", nil, ids)}
	})),
	"update_shopping_item": write(ofInput("shopping", "id")),
	"delete_shopping_item": write(ofInput("shopping", "id")),
}

// truthy is Boolean(value) of a JSON value.
func truthy(v any) bool {
	switch x := v.(type) {
	case nil, js.Undefined:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0 && x == x
	}
	return true
}
