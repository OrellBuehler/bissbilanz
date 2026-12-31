package mealplan_test

import (
	"testing"

	m "github.com/OrellBuehler/bissbilanz/backend/internal/mealplan"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func orNil(s string) any { return vectors.OrNull(s, s != "") }

func TestVectors(t *testing.T) {
	groups := map[string]func(args vectors.Args) (any, error){
		"weekStart": func(args vectors.Args) (any, error) {
			var date string
			args.Into(&date)
			return m.WeekStart(date), nil
		},
		"isoWeek": func(args vectors.Args) (any, error) {
			var date string
			args.Into(&date)
			return m.ISOWeek(date), nil
		},
		"week": func(args vectors.Args) (any, error) {
			var meals []m.PlannedMeal
			var date string
			args.Into(&meals, &date)
			return m.Week(meals, date), nil
		},
		"cooked": func(args vectors.Args) (any, error) {
			var meals []m.PlannedMeal
			args.Into(&meals)
			out := []any{}
			for _, meal := range meals {
				out = append(out, []float64{m.EatenServings(meals, meal), m.LeftoverRest(meals, meal)})
			}
			return out, nil
		},
		"words": func(args vectors.Args) (any, error) {
			var name string
			var brand *string
			var labels []string
			args.Into(&name, &brand, &labels)
			return []any{m.NormalizeText(name), m.ShoppingName(name, brand), m.DepartmentOf(name, labels), m.IsPantryStaple(name, labels)}, nil
		},
		"category": func(args vectors.Args) (any, error) {
			var food m.PlanFood
			var prefs []m.ShoppingPref
			args.Into(&food, &prefs)
			byKey := map[string]m.ShoppingPref{}
			for _, p := range prefs {
				byKey[p.Key] = p
			}
			found := m.ShoppingCategory(food, byKey)
			return []any{found, m.KnownCategory(found), orNil(m.OrderBrand(found))}, nil
		},
		"known": func(args vectors.Args) (any, error) {
			var category string
			args.Into(&category)
			return []any{m.KnownCategory(category), orNil(m.OrderBrand(category))}, nil
		},
		"needs": func(args vectors.Args) (any, error) {
			var in m.ShoppingInput
			args.Into(&in)
			return m.ShoppingNeeds(in), nil
		},
		"rebuild": func(args vectors.Args) (any, error) {
			var in m.RebuildInput
			args.Into(&in)
			return m.RebuildShoppingList(in), nil
		},
		"groups": func(args vectors.Args) (any, error) {
			var items []m.ShoppingItem
			args.Into(&items)
			return m.GroupShoppingItems(items), nil
		},
		"parse": func(args vectors.Args) (any, error) {
			var text string
			args.Into(&text)
			parsed, ok := m.ParseShoppingText(text)
			return vectors.OrNull(parsed, ok), nil
		},
		"own": func(args vectors.Args) (any, error) {
			var text, id string
			var prefs []m.ShoppingPref
			args.Into(&text, &id, &prefs)
			item, ok := m.OwnShoppingItem(text, id, prefs)
			return vectors.OrNull(item, ok), nil
		},
	}
	for name, fn := range groups {
		vectors.Replay(t, name, fn)
	}
}
