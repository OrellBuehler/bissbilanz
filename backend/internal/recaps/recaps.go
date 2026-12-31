// Package recaps stores the years in review of signed-in accounts.
package recaps

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/recap"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

type Viewer struct {
	ID      string
	IsAdmin bool
}

type Result struct {
	Year      int  `json:"year"`
	Preview   bool `json:"preview"`
	Finalized bool `json:"finalized"`
	// Recap is a *recap.Recap just built, else the stored snapshot.
	Recap      any       `json:"recap"`
	ShareItems *[]string `json:"shareItems"`
}

type Listed struct {
	Year    int  `json:"year"`
	Preview bool `json:"preview"`
}

const (
	defaultWaterGoalML = 2000
	day                = 24 * time.Hour
)

func foodKey(foodID, recipeID, name *string) *string {
	var key string
	switch {
	case foodID != nil:
		key = "food:" + *foodID
	case recipeID != nil:
		key = "recipe:" + *recipeID
	case name != nil && *name != "":
		key = "quick:" + js.ToLower(js.Trim(*name))
	default:
		return nil
	}
	return &key
}

// lastPerDay keeps the last row of each day, in the order the days came in.
func lastPerDay[T any](rows []T, date func(T) string) []T {
	at := map[string]int{}
	out := []T{}
	for _, row := range rows {
		if i, seen := at[date(row)]; seen {
			out[i] = row
			continue
		}
		at[date(row)] = len(out)
		out = append(out, row)
	}
	return out
}

func optionalInstant(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := js.ISOString(*t)
	return &s
}

type entryRow struct {
	Date           string     `db:"date"`
	Meal           string     `db:"meal_type"`
	FoodID         *string    `db:"food_id"`
	RecipeID       *string    `db:"recipe_id"`
	SupplementID   *string    `db:"supplement_id"`
	SupplementName *string    `db:"supplement_name"`
	FoodKind       *string    `db:"food_kind"`
	Servings       float64    `db:"servings"`
	EatenAt        *time.Time `db:"eaten_at"`
	FoodName       *string    `db:"food_name"`
	foods.Macros
}

// GatherInput is gatherRecapInput: the diary of a year as buildRecap reads it.
func GatherInput(ctx context.Context, userID string, year int, zone string) (recap.Input, error) {
	var none recap.Input
	from := strconv.Itoa(year) + "-01-01"
	to := strconv.Itoa(year) + "-12-31"

	entries, err := db.All[entryRow](ctx, app.DB(), db.F(`?
		select food_entries.date, food_entries.meal_type, food_entries.food_id, food_entries.recipe_id,
			food_entries.supplement_id, supplements.name as supplement_name, foods.kind as food_kind,
			food_entries.servings, food_entries.eaten_at, ?
		from food_entries
		left join foods on (food_entries.food_id = foods.id and foods.user_id = ?)
		left join recipes on (food_entries.recipe_id = recipes.id and recipes.user_id = ?)
		left join supplements on (food_entries.supplement_id = supplements.id and supplements.user_id = ?)
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		where (food_entries.user_id = ? and food_entries.date >= ? and food_entries.date <= ?)
		order by food_entries.date asc, food_entries.created_at asc, food_entries.id asc`,
		foods.RecipeMacrosCTE(userID), foods.EntryMacroColumns(), userID, userID, userID, userID, from, to))
	if err != nil {
		return none, err
	}
	earlier, err := db.All[struct {
		FoodID   *string `db:"food_id"`
		RecipeID *string `db:"recipe_id"`
	}](ctx, app.DB(), db.F(`
		select distinct food_id, recipe_id from food_entries
		where (food_entries.user_id = ? and food_entries.date < ?)`, userID, from))
	if err != nil {
		return none, err
	}
	earlierDays, err := db.One[int](ctx, app.DB(), db.F(`
		select count(distinct food_entries.date) from food_entries
		left join foods on (food_entries.food_id = foods.id and foods.user_id = ?)
		where (food_entries.user_id = ? and food_entries.date < ? and ?)`,
		userID, userID, from, ownership.IsEatenEntry()))
	if err != nil {
		return none, err
	}
	weights, err := db.All[struct {
		Date string  `db:"entry_date"`
		Kg   float64 `db:"weight_kg"`
	}](ctx, app.DB(), db.F(`
		select entry_date, weight_kg from weight_entries
		where (weight_entries.user_id = ? and weight_entries.entry_date >= ? and weight_entries.entry_date <= ?)
		order by weight_entries.entry_date asc, weight_entries.logged_at asc`, userID, from, to))
	if err != nil {
		return none, err
	}
	type night struct {
		Date     string     `db:"entry_date"`
		Minutes  float64    `db:"duration_minutes"`
		Bedtime  *time.Time `db:"bedtime"`
		WakeTime *time.Time `db:"wake_time"`
	}
	nights, err := db.All[night](ctx, app.DB(), db.F(`
		select entry_date, duration_minutes, bedtime, wake_time from sleep_entries
		where (sleep_entries.user_id = ? and sleep_entries.entry_date >= ? and sleep_entries.entry_date <= ?)
		order by sleep_entries.entry_date asc`, userID, from, to))
	if err != nil {
		return none, err
	}
	water, err := db.All[struct {
		Date string   `db:"date"`
		ML   *float64 `db:"water_ml"`
	}](ctx, app.DB(), db.F(`
		select date, water_ml from day_properties
		where (day_properties.user_id = ? and day_properties.date >= ? and day_properties.date <= ?)
		order by day_properties.date asc`, userID, from, to))
	if err != nil {
		return none, err
	}
	first, okFirst := dates.Parse(from)
	last, okLast := dates.Parse(to)
	if !okFirst || !okLast {
		return none, errors.New("Invalid time value")
	}
	fasts, err := db.All[struct {
		StartedAt time.Time `db:"started_at"`
		EndedAt   time.Time `db:"ended_at"`
	}](ctx, app.DB(), db.F(`
		select started_at, ended_at from fasting_sessions
		where (fasting_sessions.user_id = ? and fasting_sessions.ended_at >= ? and fasting_sessions.ended_at <= ?)
		order by fasting_sessions.ended_at asc`, userID, first.Add(-day), last.Add(2*day)))
	if err != nil {
		return none, err
	}
	waterGoal, err := db.One[*float64](ctx, app.DB(), db.F(
		"select water_goal_ml from user_preferences where user_preferences.user_id = ?", userID))
	if err != nil {
		return none, err
	}

	input := recap.Input{Year: year, TimeZone: zone, WaterGoalML: defaultWaterGoalML,
		Earlier: recap.Earlier{Foods: []string{}}, Entries: []recap.Entry{}, Weights: []recap.Weighing{},
		Sleep: []recap.Night{}, Supplements: []recap.Supplement{}, Water: []recap.Water{}, Fasts: []recap.Fast{}}
	if waterGoal != nil && *waterGoal != nil {
		input.WaterGoalML = **waterGoal
	}
	if earlierDays != nil {
		input.Earlier.Days = *earlierDays
	}
	for _, row := range earlier {
		if key := foodKey(row.FoodID, row.RecipeID, nil); key != nil {
			input.Earlier.Foods = append(input.Earlier.Foods, *key)
		}
	}
	taken := map[string]int{}
	for _, row := range entries {
		if row.SupplementID != nil && row.SupplementName != nil && *row.SupplementName != "" {
			item := recap.Supplement{Date: row.Date, Name: *row.SupplementName}
			key := row.Date + "|" + *row.SupplementID
			if i, seen := taken[key]; seen {
				input.Supplements[i] = item
			} else {
				taken[key] = len(input.Supplements)
				input.Supplements = append(input.Supplements, item)
			}
		}
		input.Entries = append(input.Entries, recap.Entry{
			Date: row.Date, Meal: row.Meal, Food: foodKey(row.FoodID, row.RecipeID, row.FoodName), Name: row.FoodName,
			Calories: row.Calories * row.Servings, Protein: row.Protein * row.Servings, Carbs: row.Carbs * row.Servings,
			Fat: row.Fat * row.Servings, Fiber: row.Fiber * row.Servings, EatenAt: optionalInstant(row.EatenAt),
			Supplement: row.SupplementID != nil || (row.FoodKind != nil && *row.FoodKind == "supplement"),
		})
	}
	for _, w := range weights {
		if n := len(input.Weights); n > 0 && input.Weights[n-1].Date == w.Date {
			input.Weights[n-1].Kg = w.Kg
			continue
		}
		input.Weights = append(input.Weights, recap.Weighing{Date: w.Date, Kg: w.Kg})
	}
	for _, n := range lastPerDay(nights, func(n night) string { return n.Date }) {
		input.Sleep = append(input.Sleep, recap.Night{Date: n.Date, Minutes: n.Minutes,
			Bedtime: optionalInstant(n.Bedtime), WakeTime: optionalInstant(n.WakeTime)})
	}
	for _, w := range water {
		if w.ML != nil && *w.ML != 0 {
			input.Water = append(input.Water, recap.Water{Date: w.Date, ML: *w.ML})
		}
	}
	for _, f := range fasts {
		input.Fasts = append(input.Fasts, recap.Fast{StartedAt: js.ISOString(f.StartedAt), EndedAt: js.ISOString(f.EndedAt)})
	}
	return input, nil
}

func build(ctx context.Context, userID string, year int, zone string) (*recap.Recap, error) {
	input, err := GatherInput(ctx, userID, year, zone)
	if err != nil {
		return nil, err
	}
	return recap.Build(input)
}

func todayOf(ctx context.Context, userID string) (today, zone string, err error) {
	if zone, err = preferences.UserTimeZone(ctx, userID); err != nil {
		return "", "", err
	}
	today, err = dates.Today(zone)
	return today, zone, err
}

// previewYear is the running year, which admins see before it is unlocked; 0 for
// everyone else.
func previewYear(viewer Viewer, today string) int {
	year := int(js.ParseNumber(js.Slice(today, 0, 4)))
	if viewer.IsAdmin && year >= recap.FirstRecapYear && !recap.IsUnlocked(year, today) {
		return year
	}
	return 0
}

// List is listRecaps.
func List(ctx context.Context, viewer Viewer) ([]Listed, error) {
	today, _, err := todayOf(ctx, viewer.ID)
	if err != nil {
		return nil, err
	}
	preview := previewYear(viewer, today)
	stored, err := db.All[int](ctx, app.DB(), db.F("select year from year_recaps where year_recaps.user_id = ?", viewer.ID))
	if err != nil {
		return nil, err
	}
	logged, err := db.All[struct {
		Year int `db:"year"`
		Days int `db:"days"`
	}](ctx, app.DB(), db.F(`
		select EXTRACT(YEAR FROM food_entries.date)::int as year, count(distinct food_entries.date) as days
		from food_entries
		left join foods on (food_entries.food_id = foods.id and foods.user_id = ?)
		where (food_entries.user_id = ? and ? and food_entries.date >= ?)
		group by EXTRACT(YEAR FROM food_entries.date)::int`,
		viewer.ID, viewer.ID, ownership.IsEatenEntry(), strconv.Itoa(recap.FirstRecapYear)+"-01-01"))
	if err != nil {
		return nil, err
	}
	years := stored
	for _, row := range logged {
		if row.Days >= recap.MinLoggedDays && (recap.IsUnlocked(row.Year, today) || (preview != 0 && row.Year == preview)) &&
			!slices.Contains(years, row.Year) {
			years = append(years, row.Year)
		}
	}
	slices.SortFunc(years, func(a, b int) int { return b - a })
	out := make([]Listed, len(years))
	for i, year := range years {
		out[i] = Listed{year, preview != 0 && year == preview}
	}
	return out, nil
}

// previousShareItems is the share choice of the last year before this one.
func previousShareItems(ctx context.Context, userID string, year int) (*[]string, error) {
	row, err := db.One[*[]string](ctx, app.DB(), db.F(`
		select share_items from year_recaps
		where (year_recaps.user_id = ? and year_recaps.year < ?)
		order by year_recaps.year desc limit ?`, userID, year, 1))
	if err != nil || row == nil {
		return nil, err
	}
	return *row, nil
}

func stored(ctx context.Context, userID string, year int) (*db.YearRecapsRow, error) {
	return db.One[db.YearRecapsRow](ctx, app.DB(), db.F(
		"select ? from year_recaps where (year_recaps.user_id = ? and year_recaps.year = ?)",
		db.YearRecaps.Columns(""), userID, year))
}

func asResult(year int, row *db.YearRecapsRow) *Result {
	if row == nil {
		return nil
	}
	return &Result{Year: year, Finalized: row.FinalizedAt != nil, Recap: row.Data, ShareItems: row.ShareItems}
}

// Get is getRecap: nil when there is no review of the year. A review is
// calculated again on every read until the year has settled.
func Get(ctx context.Context, viewer Viewer, year int) (*Result, error) {
	today, zone, err := todayOf(ctx, viewer.ID)
	if err != nil {
		return nil, err
	}

	if preview := previewYear(viewer, today); preview != 0 && preview == year {
		built, err := build(ctx, viewer.ID, year, zone)
		if err != nil || built == nil {
			return nil, err
		}
		items, err := previousShareItems(ctx, viewer.ID, year)
		if err != nil {
			return nil, err
		}
		return &Result{Year: year, Preview: true, Recap: built, ShareItems: items}, nil
	}

	kept, err := stored(ctx, viewer.ID, year)
	if err != nil {
		return nil, err
	}
	if (kept != nil && kept.FinalizedAt != nil) || !recap.IsUnlocked(year, today) {
		return asResult(year, kept), nil
	}

	built, err := build(ctx, viewer.ID, year, zone)
	if err != nil {
		if kept == nil {
			return nil, err
		}
		report.Error(ctx, err)
		return asResult(year, kept), nil
	}
	if built == nil {
		return asResult(year, kept), nil
	}

	var finalizedAt any
	if recap.IsSettled(year, today) {
		finalizedAt = clock.Now()
	}
	updatedAt := clock.Now()
	items, err := previousShareItems(ctx, viewer.ID, year)
	if err != nil {
		return nil, err
	}
	var shareItems any
	if items != nil {
		shareItems = *items
	}
	insert := js.NewObject("userId", viewer.ID, "year", year, "shareItems", shareItems,
		"version", built.Version, "data", built, "finalizedAt", finalizedAt, "updatedAt", updatedAt)
	set := js.NewObject("version", built.Version, "data", built, "finalizedAt", finalizedAt, "updatedAt", updatedAt)
	row, err := db.One[db.YearRecapsRow](ctx, app.DB(), db.InsertInto(db.YearRecaps, insert).Append(
		db.F("on conflict (user_id, year) do update set ? where year_recaps.finalized_at is null",
			db.UpdateSet(db.YearRecaps, set)),
		db.YearRecaps.Returning()))
	if err != nil {
		return nil, err
	}
	// Nothing comes back when another request has frozen the year meanwhile.
	if row == nil {
		if row, err = stored(ctx, viewer.ID, year); err != nil {
			return nil, err
		}
	}
	return asResult(year, row), nil
}

// UpdateShare is updateRecapShare: nil without a review of the year.
func UpdateShare(ctx context.Context, userID string, year int, items []string) (*[]string, error) {
	row, err := db.One[*[]string](ctx, app.DB(), db.F(
		"update year_recaps set ? where (year_recaps.user_id = ? and year_recaps.year = ?) returning share_items",
		db.UpdateSet(db.YearRecaps, js.NewObject("shareItems", items)), userID, year))
	if err != nil || row == nil {
		return nil, err
	}
	return *row, nil
}
