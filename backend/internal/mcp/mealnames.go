package mcp

// $lib/server/mcp/meal-names.ts.

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
)

func mealKey(name string) string { return js.ToLower(meals.Normalize(name)) }

// canonicalMeal is a meal the user has, under its stored name: a default by its
// alias, a custom meal type ignoring case, whose id it also gives (else nil).
func canonicalMeal(name string, custom []mealtypes.MealType) (string, any, bool) {
	trimmed := js.Trim(name)
	alias := mealKey(trimmed)
	for _, meal := range meals.DefaultMealTypes {
		if js.ToLower(meal) == alias {
			return meal, nil, true
		}
	}
	for _, own := range custom {
		if js.ToLower(own.Name) == js.ToLower(trimmed) {
			return own.Name, own.ID, true
		}
	}
	return "", nil, false
}

func unknownMeal(name string) string {
	return `Unknown meal type "` + name + `": use Breakfast, Lunch, Dinner, Snacks or one of the user's custom meal types (list_meal_types)`
}

// dedupe is [...new Set(values)].
func dedupe[T comparable](values []T) []T {
	out := []T{}
	for _, v := range values {
		if !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

// resolveMealOrder is a meal order with stored names, each meal once. It returns
// the message for an unknown name.
func resolveMealOrder(order []any, custom []mealtypes.MealType) ([]any, string) {
	names := []any{}
	for _, v := range order {
		name, _ := v.(string)
		meal, _, ok := canonicalMeal(name, custom)
		if !ok {
			return nil, unknownMeal(name)
		}
		names = append(names, meal)
	}
	return dedupe(names), ""
}

// resolveTimeWindows gives favourite time windows as the server stores them: a
// custom meal with its id and current name, a default meal with its canonical
// name. It returns the message for a name that does not fit.
func resolveTimeWindows(windows []any, custom []mealtypes.MealType) ([]any, string) {
	resolved := []any{}
	for _, v := range windows {
		window, _ := v.(*js.Object)
		mealType, _ := window.Get("mealType").(string)
		if id, _ := window.Get("customMealTypeId").(string); id != "" {
			at := slices.IndexFunc(custom, func(m mealtypes.MealType) bool { return m.ID == id })
			if at < 0 {
				return nil, "customMealTypeId " + id + " is not one of the user's custom meal types"
			}
			own := custom[at]
			if js.ToLower(js.Trim(mealType)) != js.ToLower(own.Name) {
				return nil, `mealType "` + mealType + `" does not match customMealTypeId ` + own.ID + `, which is "` + own.Name + `"`
			}
			resolved = append(resolved, window.Clone().Set("mealType", own.Name).Set("customMealTypeId", own.ID))
			continue
		}
		name, id, ok := canonicalMeal(mealType, custom)
		if !ok {
			return nil, unknownMeal(mealType)
		}
		resolved = append(resolved, window.Clone().Set("mealType", name).Set("customMealTypeId", id))
	}
	return resolved, ""
}

var listPreferences = []string{"widgetOrder", "visibleNutrients", "pinnedInsights"}

func needsMealTypes(patch *js.Object) bool {
	_, order := patch.Get("mealOrder").([]any)
	_, windows := patch.Get("favoriteMealTimeframes").([]any)
	return order || windows
}

// ResolvePreferencePatch is a preferences change as it is stored: lists without
// repeats, meals under their stored names. It returns the message for an unknown
// or mismatched meal.
func ResolvePreferencePatch(patch *js.Object, custom []mealtypes.MealType) (*js.Object, string) {
	resolved := patch.Clone()
	for _, key := range listPreferences {
		if list, ok := resolved.Get(key).([]any); ok {
			resolved.Set(key, dedupe(list))
		}
	}
	if order, ok := resolved.Get("mealOrder").([]any); ok {
		names, message := resolveMealOrder(order, custom)
		if message != "" {
			return nil, message
		}
		resolved.Set("mealOrder", names)
	}
	if windows, ok := resolved.Get("favoriteMealTimeframes").([]any); ok {
		rows, message := resolveTimeWindows(windows, custom)
		if message != "" {
			return nil, message
		}
		resolved.Set("favoriteMealTimeframes", rows)
	}
	return resolved, ""
}
