package mcp

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/reminders"
)

func init() {
	Register(
		Tool{"get_goals", getGoals},
		Tool{"update_goals", updateGoals},
		Tool{"get_preferences", getPreferences},
		Tool{"update_preferences", updatePreferences},
		Tool{"get_day_properties", getDayProperties},
		Tool{"set_day_properties", setDayProperties},
		Tool{"delete_day_properties", deleteDayProperties},
		Tool{"list_meal_types", listMealTypes},
		Tool{"create_meal_type", createMealType},
		Tool{"update_meal_type", updateMealType},
		Tool{"delete_meal_type", deleteMealType},
		Tool{"list_reminders", listReminders},
		Tool{"create_reminder", createReminder},
		Tool{"update_reminder", updateReminder},
		Tool{"delete_reminder", deleteReminder},
	)
}

func getGoals(ctx context.Context, userID string, _ any) (any, error) {
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, wrap("get goals", err)
	}
	return js.NewObject("goals", stored), nil
}

func updateGoals(ctx context.Context, userID string, args any) (any, error) {
	stored, err := goals.Upsert(ctx, userID, args, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "goals", stored), nil
}

// assistantPreferenceFields is ASSISTANT_PREFERENCE_FIELDS.
var assistantPreferenceFields = []string{
	"showChartWidget", "showFavoritesWidget", "showSupplementsWidget", "showWeightWidget",
	"showMealBreakdownWidget", "showTopFoodsWidget", "showSleepWidget", "showFastingWidget", "showWaterWidget",
	"showActivityWidget", "showNotesWidget", "showRecipeSuggestionsWidget", "widgetOrder", "startPage",
	"favoriteTapAction", "favoriteMealAssignmentMode", "favoriteMealTimeframes", "mealOrder", "pinnedInsights",
	"visibleNutrients", "waterGoalMl", "activityGoalAdjustment", "activityCreditPercent", "todayHeroFigure",
	"nutrientReferenceSet", "customNutrientReferences",
}

func getPreferences(ctx context.Context, userID string, _ any) (any, error) {
	stored, err := preferences.Get(ctx, userID)
	if err != nil {
		return nil, wrap("get preferences", err)
	}
	if stored == nil {
		locale, err := preferences.UserLocale(ctx, userID)
		if err != nil {
			return nil, wrap("get preferences", err)
		}
		return js.NewObject("preferences", preferences.Default().Set("locale", locale)), nil
	}
	out := plain(stored).(*js.Object)
	out.Delete("userId")
	return js.NewObject("preferences", out), nil
}

func updatePreferences(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	requested := js.NewObject()
	for _, key := range a.Keys() {
		if v := a.Get(key); slices.Contains(assistantPreferenceFields, key) && !js.IsUndefined(v) {
			requested.Set(key, v)
		}
	}
	if requested.Len() == 0 {
		return js.NewObject("error", "Pass at least one preference to change"), nil
	}
	var custom []mealtypes.MealType
	if needsMealTypes(requested) {
		var err error
		if custom, err = mealtypes.List(ctx, userID); err != nil {
			return nil, wrap("update preferences", err)
		}
	}
	patch, message, err := ResolvePreferencePatch(requested, custom)
	if err != nil {
		return nil, wrap("update preferences", err)
	}
	if message != "" {
		return js.NewObject("error", message), nil
	}
	stored, err := preferences.Update(ctx, userID, patch, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	saved := plain(stored).(*js.Object)
	changed := js.NewObject()
	for _, key := range patch.Keys() {
		if v, ok := saved.Lookup(key); ok {
			changed.Set(key, v)
		}
	}
	return js.NewObject("success", true, "preferences", changed), nil
}

func getDayProperties(ctx context.Context, userID string, args any) (any, error) {
	date, _ := args.(*js.Object).Get("date").(string)
	properties, err := dayproperties.Get(ctx, userID, date)
	if err != nil {
		return nil, wrap("get day properties", err)
	}
	return js.NewObject("date", date, "properties", properties), nil
}

func setDayProperties(ctx context.Context, userID string, args any) (any, error) {
	date, patch := idAndPatch(args, "date")
	properties, err := dayproperties.Set(ctx, userID, date, patch, nil)
	if err != nil {
		return nil, wrap("set day properties", err)
	}
	return js.NewObject("success", true, "properties", properties), nil
}

func deleteDayProperties(ctx context.Context, userID string, args any) (any, error) {
	date, _ := args.(*js.Object).Get("date").(string)
	if _, err := dayproperties.Delete(ctx, userID, date, nil); err != nil {
		return nil, wrap("delete day properties", err)
	}
	return js.NewObject("success", true), nil
}

func listMealTypes(ctx context.Context, userID string, _ any) (any, error) {
	list, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, wrap("list meal types", err)
	}
	return js.NewObject("mealTypes", list), nil
}

const int4Max = 2147483647

func mealTypeTaken(name string, others []mealtypes.MealType) (bool, error) {
	key, err := mealKey(name)
	if err != nil {
		return false, err
	}
	return slices.ContainsFunc(meals.DefaultMealTypes, func(m string) bool { return js.ToLower(m) == key }) ||
		slices.ContainsFunc(others, func(m mealtypes.MealType) bool { return js.ToLower(m.Name) == key }), nil
}

func mealTypeExists(name string) *js.Object {
	return js.NewObject("error", `A meal type named "`+name+`" already exists`)
}

func createMealType(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	existing, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, wrap("create meal type", err)
	}
	name, _ := a.Get("name").(string)
	name = js.Trim(name)
	if name != "" {
		taken, err := mealTypeTaken(name, existing)
		if err != nil {
			return nil, wrap("create meal type", err)
		}
		if taken {
			return mealTypeExists(name), nil
		}
	}
	sortOrder, ok := a.Get("sortOrder").(float64)
	if !ok {
		last := 0
		for _, mealType := range existing {
			last = max(last, mealType.SortOrder)
		}
		sortOrder = float64(min(last+1, int4Max))
	}
	created, err := mealtypes.Create(ctx, userID, js.NewObject("name", name, "sortOrder", sortOrder))
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "mealTypeId", created.ID, "mealType", created), nil
}

func updateMealType(ctx context.Context, userID string, args any) (any, error) {
	id, patch := idAndPatch(args, "mealTypeId")
	if !hasFields(patch) {
		return nothingToChange(), nil
	}
	list, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, wrap("update meal type", err)
	}
	at := slices.IndexFunc(list, func(m mealtypes.MealType) bool { return m.ID == id })
	if at < 0 {
		return js.NewObject("error", "Meal type not found"), nil
	}
	current := list[at]
	name, named := patch.Get("name").(string)
	name = js.Trim(name)
	if name != "" && name != current.Name {
		taken, err := mealTypeTaken(name, slices.Delete(slices.Clone(list), at, at+1))
		if err != nil {
			return nil, wrap("update meal type", err)
		}
		if taken {
			return mealTypeExists(name), nil
		}
	}
	changes := js.NewObject()
	if named {
		changes.Set("name", name)
	}
	if v := patch.Get("sortOrder"); !js.IsUndefined(v) {
		changes.Set("sortOrder", v)
	}
	// A rename carries the reminders, time windows and meal order in one transaction.
	write := mealtypes.Update
	if named {
		write = mealtypes.Rename
	}
	updated, err := write(ctx, userID, current.ID, changes)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if updated == nil {
		return js.NewObject("error", "Meal type not found"), nil
	}
	return js.NewObject("success", true, "mealTypeId", current.ID, "mealType", updated), nil
}

func deleteMealType(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("mealTypeId").(string)
	list, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, wrap("delete meal type", err)
	}
	if !slices.ContainsFunc(list, func(m mealtypes.MealType) bool { return m.ID == id }) {
		return js.NewObject("error", "Meal type not found"), nil
	}
	if err := mealtypes.Delete(ctx, userID, id); err != nil {
		return nil, wrap("delete meal type", err)
	}
	return js.NewObject("success", true), nil
}

var everyDay = []int{0, 1, 2, 3, 4, 5, 6}

func reminderView(row reminders.Reminder) *js.Object {
	return js.NewObject("id", row.ID, "kind", row.Kind, "mealType", row.MealType, "time", row.Time,
		"weekdays", row.Weekdays, "enabled", row.Enabled)
}

// weekdaysOf is days(): the weekdays as a set.
func weekdaysOf(weekdays []int) []int {
	out := dedupe(weekdays)
	slices.Sort(out)
	return out
}

// intList is a validated list of weekdays.
func intList(v any) []int {
	list, _ := v.([]any)
	out := make([]int, len(list))
	for i, item := range list {
		n, _ := item.(float64)
		out[i] = int(n)
	}
	return out
}

// storedMealName puts the meal of a reminder under its stored name: a logged
// meal silences it only by that name. It returns the message for an unknown one.
func storedMealName(ctx context.Context, userID string, args *js.Object) (string, error) {
	name, ok := args.Get("mealType").(string)
	if !ok {
		return "", nil
	}
	custom, err := mealtypes.List(ctx, userID)
	if err != nil {
		return "", err
	}
	meal, _, known, err := canonicalMeal(name, custom)
	if err != nil {
		return "", err
	}
	if !known {
		return unknownMeal(name), nil
	}
	args.Set("mealType", meal)
	return "", nil
}

type reminderKey struct {
	kind     string
	mealType any
	time     string
	weekdays []int
}

// identicalReminder is the error for a reminder that already exists, or nil.
func identicalReminder(ctx context.Context, userID string, key reminderKey, excludeID string) (*js.Object, error) {
	list, err := reminders.List(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, row := range list {
		var mealType any
		if row.MealType != nil {
			mealType = *row.MealType
		}
		if row.ID != excludeID && row.Kind == key.kind && mealType == key.mealType && row.Time == key.time &&
			slices.Equal(weekdaysOf(row.Weekdays), weekdaysOf(key.weekdays)) {
			return js.NewObject("error", "An identical reminder already exists ("+row.ID+"); change that one instead"), nil
		}
	}
	return nil, nil
}

func listReminders(ctx context.Context, userID string, _ any) (any, error) {
	list, err := reminders.List(ctx, userID)
	if err != nil {
		return nil, wrap("list reminders", err)
	}
	views := make([]any, len(list))
	for i, row := range list {
		views[i] = reminderView(row)
	}
	return js.NewObject("reminders", views), nil
}

// textOrNil is `value ?? null` of a validated optional string.
func textOrNil(v any) any {
	if s, ok := v.(string); ok {
		return s
	}
	return nil
}

func createReminder(ctx context.Context, userID string, args any) (any, error) {
	input := args.(*js.Object).Clone()
	message, err := storedMealName(ctx, userID, input)
	if err != nil {
		return nil, wrap("create reminder", err)
	}
	if message != "" {
		return js.NewObject("error", message), nil
	}
	key := reminderKey{weekdays: intList(input.Get("weekdays"))}
	key.kind, _ = input.Get("kind").(string)
	key.time, _ = input.Get("time").(string)
	if key.kind == "meal" {
		key.mealType = textOrNil(input.Get("mealType"))
	}
	if len(key.weekdays) == 0 {
		key.weekdays = everyDay
	}
	twin, err := identicalReminder(ctx, userID, key, "")
	if err != nil {
		return nil, wrap("create reminder", err)
	}
	if twin != nil {
		return twin, nil
	}
	created, err := reminders.Create(ctx, userID, input, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	return js.NewObject("success", true, "reminderId", created.ID, "reminder", reminderView(*created)), nil
}

func updateReminder(ctx context.Context, userID string, args any) (any, error) {
	id, patch := idAndPatch(args, "reminderId")
	if !hasFields(patch) {
		return nothingToChange(), nil
	}
	current, err := reminders.Get(ctx, userID, id)
	if err != nil {
		return nil, wrap("update reminder", err)
	}
	if current == nil {
		return js.NewObject("error", "Reminder not found"), nil
	}
	message, err := storedMealName(ctx, userID, patch)
	if err != nil {
		return nil, wrap("update reminder", err)
	}
	if message != "" {
		return js.NewObject("error", message), nil
	}
	key := reminderKey{kind: current.Kind, time: current.Time, weekdays: current.Weekdays}
	if kind, ok := patch.Get("kind").(string); ok {
		key.kind = kind
	}
	if key.kind == "meal" {
		if v, ok := patch.Lookup("mealType"); ok && !js.IsUndefined(v) {
			key.mealType = v
		} else if current.MealType != nil {
			key.mealType = *current.MealType
		}
	}
	if time, ok := patch.Get("time").(string); ok {
		key.time = time
	}
	if v := patch.Get("weekdays"); !js.IsNullish(v) {
		key.weekdays = intList(v)
	}
	twin, err := identicalReminder(ctx, userID, key, id)
	if err != nil {
		return nil, wrap("update reminder", err)
	}
	if twin != nil {
		return twin, nil
	}
	updated, err := reminders.Update(ctx, userID, id, patch, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if updated == nil {
		return js.NewObject("error", "Reminder not found"), nil
	}
	return js.NewObject("success", true, "reminderId", id, "reminder", reminderView(*updated)), nil
}

func deleteReminder(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("reminderId").(string)
	// Deleting reports nothing, so a foreign or unknown id is caught here.
	current, err := reminders.Get(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete reminder", err)
	}
	if current == nil {
		return js.NewObject("error", "Reminder not found"), nil
	}
	if err := reminders.Delete(ctx, userID, id); err != nil {
		return nil, wrap("delete reminder", err)
	}
	return js.NewObject("success", true), nil
}
