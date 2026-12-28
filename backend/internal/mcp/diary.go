package mcp

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func init() {
	Register(
		Tool{"get_daily_status", getDailyStatus},
		Tool{"log_food", logFood},
		Tool{"list_entries", listEntries},
		Tool{"update_entry", updateEntry},
		Tool{"delete_entry", deleteEntry},
		Tool{"copy_entries", copyEntries},
	)
}

// dayEntryLimit is the page listEntriesByDate reads by default.
const dayEntryLimit = 100

// argDay is `args.key ?? today`.
func argDay(ctx context.Context, userID string, args *js.Object, key string) (string, error) {
	if date, ok := args.Get(key).(string); ok {
		return date, nil
	}
	return todayForUser(ctx, userID)
}

// entryError answers a failed write of an entry. createEntry and updateEntry
// return what the write fails with, but check the meal type before it: a check
// that cannot run is thrown.
func entryError(ctx context.Context, userID, op string, args *js.Object, err error) (any, error) {
	var invalid *zod.Error
	if name, _ := args.Get("mealType").(string); name != "" && !errors.As(err, &invalid) {
		if _, thrown := foods.ValidateMealType(ctx, userID, name, nil); thrown != nil {
			return nil, wrap(op, thrown)
		}
	}
	return resultError(ctx, err), nil
}

// dailyStatus is formatDailyStatus of a stored day, with the entries it read.
func dailyStatus(ctx context.Context, userID, date string) (*js.Object, []foods.DayEntry, error) {
	entries, err := foods.ListByDate(ctx, userID, date, dayEntryLimit, 0)
	if err != nil {
		return nil, nil, err
	}
	stored, err := goals.Get(ctx, userID)
	if err != nil {
		return nil, nil, err
	}
	properties, err := dayproperties.Get(ctx, userID, date)
	if err != nil {
		return nil, nil, err
	}
	prefs, err := preferences.Get(ctx, userID)
	if err != nil {
		return nil, nil, err
	}

	eaten := make([]StatusEntry, len(entries.Items))
	for i, e := range entries.Items {
		eaten[i] = StatusEntry{Calories: e.Calories, Protein: e.Protein, Carbs: e.Carbs, Fat: e.Fat,
			Fiber: e.Fiber, Servings: e.Servings, MealType: e.MealType}
	}
	var row *js.Object
	if stored != nil {
		row, _ = plain(stored).(*js.Object)
	}
	var adjustment *day.ActivityAdjustment
	if prefs != nil {
		percent := float64(prefs.ActivityCreditPercent)
		o := day.ActivityAdjustmentOptions(&prefs.ActivityGoalAdjustment, &percent)
		adjustment = &o
	}
	return FormatDailyStatus(eaten, row, properties, adjustment), entries.Items, nil
}

func getDailyStatus(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	date, err := argDay(ctx, userID, a, "date")
	if err != nil {
		return nil, wrap("get daily status", err)
	}
	status, entries, err := dailyStatus(ctx, userID, date)
	if err != nil {
		return nil, wrap("get daily status", err)
	}
	status.Set("date", date)
	if a.Get("includeEntries") == true {
		status.Set("entries", entries)
	}
	return status, nil
}

func logFood(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	if planned, _ := a.Get("plannedMealId").(string); planned != "" {
		logged, err := foods.EntryOfPlannedMeal(ctx, nil, userID, planned)
		if err != nil {
			return nil, wrap("log food", err)
		}
		if logged != nil {
			return js.NewObject(
				"error", "This planned meal is already logged; nothing was added. Change that entry with update_entry if needed.",
				"entryId", logged.ID, "date", logged.Date, "mealType", logged.MealType, "servings", logged.Servings), nil
		}
	}
	entry, err := foods.CreateEntry(ctx, userID, a, nil, foods.EntryInternal{})
	if err != nil {
		return entryError(ctx, userID, "log food", a, err)
	}
	status, _, err := dailyStatus(ctx, userID, entry.Date)
	if err != nil {
		return nil, wrap("log food", err)
	}
	return js.NewObject("entryId", entry.ID, "success", true, "dailyStatus", status), nil
}

func listEntries(ctx context.Context, userID string, args any) (any, error) {
	date, err := argDay(ctx, userID, args.(*js.Object), "date")
	if err != nil {
		return nil, wrap("list entries", err)
	}
	entries, err := foods.ListByDate(ctx, userID, date, dayEntryLimit, 0)
	if err != nil {
		return nil, wrap("list entries", err)
	}
	return js.NewObject("date", date, "entries", entries.Items), nil
}

func updateEntry(ctx context.Context, userID string, args any) (any, error) {
	rest := args.(*js.Object).Clone()
	id, _ := rest.Get("entryId").(string)
	rest.Delete("entryId")
	entry, err := foods.UpdateEntry(ctx, userID, id, rest, nil, nil)
	if err != nil {
		return entryError(ctx, userID, "update entry", rest, err)
	}
	if entry == nil {
		return js.NewObject("error", "Entry not found"), nil
	}
	status, _, err := dailyStatus(ctx, userID, entry.Date)
	if err != nil {
		return nil, wrap("update entry", err)
	}
	return js.NewObject("success", true, "entryId", id, "dailyStatus", status), nil
}

func deleteEntry(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("entryId").(string)
	deleted, err := foods.DeleteEntry(ctx, userID, id, nil, nil)
	if err != nil {
		return nil, wrap("delete entry", err)
	}
	if deleted == nil {
		return js.NewObject("error", "Entry not found"), nil
	}
	date, ok := a.Get("date").(string)
	if !ok {
		date = deleted.Date
	}
	status, _, err := dailyStatus(ctx, userID, date)
	if err != nil {
		return nil, wrap("delete entry", err)
	}
	return js.NewObject("success", true, "dailyStatus", status), nil
}

func copyEntries(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	to, err := argDay(ctx, userID, a, "toDate")
	if err != nil {
		return nil, wrap("copy entries", err)
	}
	from, _ := a.Get("fromDate").(string)
	copied, err := foods.CopyEntries(ctx, userID, from, to)
	if err != nil {
		return nil, wrap("copy entries", err)
	}
	status, _, err := dailyStatus(ctx, userID, to)
	if err != nil {
		return nil, wrap("copy entries", err)
	}
	return js.NewObject("success", true, "copiedCount", float64(len(copied)), "dailyStatus", status), nil
}
