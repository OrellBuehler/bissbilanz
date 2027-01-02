// Package preferences is the account's settings.
package preferences

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/contract"
	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const (
	defaultWaterGoalMl = 2000
	// DEFAULT_NUTRIENT_REFERENCE_SET of the analytics.
	defaultNutrientReferenceSet = "us"
)

// defaultHiddenMuscles is DEFAULT_HIDDEN_MUSCLES of the workouts.
var defaultHiddenMuscles = []string{"rotator-cuff", "forearms", "hip-flexors", "tibialis", "neck", "pelvic-floor"}

// Default is DEFAULT_PREFERENCES, a new object each time.
func Default() *js.Object {
	return js.NewObject(
		"showChartWidget", true,
		"showFavoritesWidget", true,
		"showSupplementsWidget", true,
		"showWeightWidget", true,
		"showMealBreakdownWidget", true,
		"showTopFoodsWidget", true,
		"showSleepWidget", true,
		"showFastingWidget", true,
		"showDayPropertiesWidget", true,
		"showWaterWidget", true,
		"showActivityWidget", true,
		"showNotesWidget", true,
		"showRecipeSuggestionsWidget", true,
		"showRatingPromptWidget", true,
		"widgetOrder", []string{
			"fasting", "water", "activity", "notes", "day-properties", "chart", "favorites", "recipe-suggestions",
			"supplements", "weight", "meal-breakdown", "top-foods", "sleep", "summary", "daylog",
		},
		"mealOrder", slices.Clone(meals.DefaultMealTypes),
		"pinnedInsights", []string{},
		"startPage", "dashboard",
		"locale", "en",
		"timeZone", "UTC",
		"favoriteTapAction", "instant",
		"favoriteMealAssignmentMode", "time_based",
		"visibleNutrients", slices.Clone(nutrients.AllKeys),
		"biologicalSex", nil,
		"waterGoalMl", float64(defaultWaterGoalMl),
		"activityGoalAdjustment", false,
		"activityCreditPercent", 50.0,
		"todayHeroFigure", day.DefaultTodayHeroFigure,
		"nutrientReferenceSet", defaultNutrientReferenceSet,
		"customNutrientReferences", nil,
		"trainingEnabled", false,
		"showTrainingWidget", false,
		"effortPrompt", "last",
		"effortScale", "left",
		"hiddenMuscles", slices.Clone(defaultHiddenMuscles),
		"trainingNotes", []string{"low_food"},
		"maxHeartRate", nil,
		"maxHeartRateSource", nil,
		"aiTaskProcessor", "assistant",
		"aiTaskProcessorKind", "assistant",
		"aiTaskAutoLog", false,
		"aiResearchNutrients", true,
		"aiWebResearch", true,
		"aiRealServings", true,
		"aiTaskCreateFoods", true,
		"chatAutoApproveAll", false,
		"chatAutoApproveDiaryDeletes", false,
		"chatAutoApproveLibraryDeletes", false,
		"chatAutoApproveLibraryChanges", false,
		"chatAutoApproveBulkChanges", false,
		"chatAutoApprovePreferences", false,
		"favoriteMealTimeframes", []any{},
	)
}

type Timeframe struct {
	ID               string  `json:"id"`
	MealType         string  `json:"mealType"`
	CustomMealTypeID *string `json:"customMealTypeId"`
	StartMinute      int     `json:"startMinute"`
	EndMinute        int     `json:"endMinute"`
	StartTime        string  `json:"startTime"`
	EndTime          string  `json:"endTime"`
	SortOrder        int     `json:"sortOrder"`
}

// Preferences is the stored row as the API shows it.
type Preferences struct {
	db.UserPreferencesRow
	AITaskProcessorKind    string      `json:"aiTaskProcessorKind"`
	Locale                 string      `json:"locale"`
	FavoriteMealTimeframes []Timeframe `json:"favoriteMealTimeframes"`
}

// UserTimeZone is getUserTimeZone: the stored zone, "UTC" without one.
func UserTimeZone(ctx context.Context, userID string) (string, error) {
	zone, err := db.One[string](ctx, app.DB(), db.F("select time_zone from user_preferences where user_id = ?", userID))
	if err != nil || zone == nil {
		return "UTC", err
	}
	return *zone, nil
}

// UserLocale is getUserLocale: the account's language, "en" when unset.
func UserLocale(ctx context.Context, userID string) (string, error) {
	locale, err := db.One[*string](ctx, app.DB(), db.F("select locale from users where id = ?", userID))
	if err != nil || locale == nil || *locale == nil {
		return "en", err
	}
	return **locale, nil
}

func unique(values []string) []string {
	out := []string{}
	for _, v := range values {
		if !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

func normalizeMealOrder(order, customNames []string) []string {
	all := meals.Merge(meals.DefaultMealTypes, customNames)
	result := []string{}
	for _, meal := range unique(order) {
		if slices.Contains(all, meal) {
			result = append(result, meal)
		}
	}
	for _, meal := range all {
		if !slices.Contains(result, meal) {
			result = append(result, meal)
		}
	}
	return result
}

func timeOfMinute(minute int) string { return fmt.Sprintf("%02d:%02d", minute/60, minute%60) }

// Get is getPreferences, nil before anything was saved.
func Get(ctx context.Context, userID string) (*Preferences, error) {
	row, err := db.One[db.UserPreferencesRow](ctx, app.DB(), db.F(
		"select ? from user_preferences where user_id = ?", db.UserPreferences.Columns(""), userID))
	if err != nil {
		return nil, err
	}
	timeframes, err := db.All[db.FavoriteMealTimeframesRow](ctx, app.DB(), db.F(
		"select ? from favorite_meal_timeframes where user_id = ? order by start_minute asc, sort_order asc",
		db.FavoriteMealTimeframes.Columns(""), userID))
	if err != nil {
		return nil, err
	}
	locale, err := UserLocale(ctx, userID)
	if err != nil {
		return nil, err
	}
	customNames, err := db.All[string](ctx, app.DB(), db.F(
		"select name from custom_meal_types where user_id = ? order by sort_order asc", userID))
	if err != nil || row == nil {
		return nil, err
	}

	out := &Preferences{UserPreferencesRow: *row, AITaskProcessorKind: row.AITaskProcessor, Locale: locale,
		FavoriteMealTimeframes: make([]Timeframe, len(timeframes))}
	out.AITaskProcessor = contract.LegacyAITaskProcessor(row.AITaskProcessor)
	out.WidgetOrder = day.NormalizeSectionOrder(row.WidgetOrder)
	out.MealOrder = normalizeMealOrder(row.MealOrder, customNames)
	// Clients key their lists by these values; a stored duplicate would crash them.
	out.VisibleNutrients = unique(row.VisibleNutrients)
	out.PinnedInsights = unique(row.PinnedInsights)
	out.HiddenMuscles = unique(row.HiddenMuscles)
	out.TrainingNotes = unique(row.TrainingNotes)
	for i, t := range timeframes {
		out.FavoriteMealTimeframes[i] = Timeframe{t.ID, t.MealType, t.CustomMealTypeID, t.StartMinute, t.EndMinute,
			timeOfMinute(t.StartMinute), timeOfMinute(t.EndMinute), t.SortOrder}
	}
	return out, nil
}

var dayDetailKeys = []struct{ key, column string }{
	{"showWaterWidget", "show_water_widget"},
	{"showActivityWidget", "show_activity_widget"},
	{"showNotesWidget", "show_notes_widget"},
}

// syncDayDetailVisibility keeps the combined toggle of older clients and the
// three split ones in step.
func syncDayDetailVisibility(ctx context.Context, userID string, data *js.Object) error {
	split := slices.ContainsFunc(dayDetailKeys, func(k struct{ key, column string }) bool { return data.Has(k.key) })
	if !split {
		if all, ok := data.Lookup("showDayPropertiesWidget"); ok {
			for _, k := range dayDetailKeys {
				data.Set(k.key, all)
			}
		}
		return nil
	}
	existing, err := db.One[struct {
		Water    bool `db:"show_water_widget"`
		Activity bool `db:"show_activity_widget"`
		Notes    bool `db:"show_notes_widget"`
	}](ctx, app.DB(), db.F(
		"select show_water_widget, show_activity_widget, show_notes_widget from user_preferences where user_id = ?", userID))
	if err != nil {
		return err
	}
	stored := [3]bool{true, true, true}
	if existing != nil {
		stored = [3]bool{existing.Water, existing.Activity, existing.Notes}
	}
	shown := false
	for i, k := range dayDetailKeys {
		on := stored[i]
		if v, ok := data.Get(k.key).(bool); ok {
			on = v
		}
		shown = shown || on
	}
	data.Set("showDayPropertiesWidget", shown)
	return nil
}

type timeframeInput struct {
	MealType         string  `json:"mealType"`
	CustomMealTypeID *string `json:"customMealTypeId"`
	StartTime        string  `json:"startTime"`
	EndTime          string  `json:"endTime"`
}

var timeframeErrors = map[string]string{
	meals.InvalidTime:     "Invalid favorite meal timeframe time format",
	meals.InvalidRange:    "Invalid favorite meal timeframe range",
	meals.Overlap:         "Favorite meal timeframes overlap",
	meals.MissingMealType: "Meal type is required for favorite meal timeframe",
}

// timeframeRows checks the windows and makes the rows that replace the stored ones.
func timeframeRows(ctx context.Context, userID string, inputs []timeframeInput) ([]*js.Object, error) {
	checked := make([]meals.TimeframeInput, len(inputs))
	for i, in := range inputs {
		checked[i] = meals.TimeframeInput{MealType: in.MealType, StartTime: in.StartTime, EndTime: in.EndTime}
	}
	if _, code := meals.ValidateTimeframes(checked); code != "" {
		return nil, api.Fail(400, timeframeErrors[code])
	}

	ids := []string{}
	for _, in := range inputs {
		if id := in.CustomMealTypeID; id != nil && *id != "" && !slices.Contains(ids, *id) {
			ids = append(ids, *id)
		}
	}
	type mealType struct {
		ID   string `db:"id"`
		Name string `db:"name"`
	}
	custom := map[string]mealType{}
	if len(ids) > 0 {
		rows, err := db.All[mealType](ctx, app.DB(), db.F("select id, name from custom_meal_types where ?",
			db.And(db.F("user_id = ?", userID), db.In(db.Raw("id"), ids))))
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			custom[row.ID] = row
		}
		if len(custom) != len(ids) {
			return nil, api.Fail(400, "One or more custom meal types are invalid")
		}
	}

	type prepared struct {
		mealType   string
		customID   *string
		start, end int
	}
	list := make([]prepared, len(inputs))
	for i, in := range inputs {
		// ValidateTimeframes has read both times already.
		start, _ := meals.ParseTimeToMinutes(in.StartTime)
		end, _ := meals.ParseTimeToMinutes(in.EndTime)
		list[i] = prepared{mealType: js.Trim(in.MealType), start: start, end: end}
		if in.CustomMealTypeID != nil {
			if meal, ok := custom[*in.CustomMealTypeID]; ok {
				list[i].mealType, list[i].customID = meal.Name, &meal.ID
			}
		}
	}
	slices.SortStableFunc(list, func(a, b prepared) int {
		if a.start != b.start {
			return a.start - b.start
		}
		return a.end - b.end
	})
	out := make([]*js.Object, len(list))
	for i, row := range list {
		out[i] = js.NewObject("userId", userID, "mealType", row.mealType, "customMealTypeId", row.customID,
			"startMinute", row.start, "endMinute", row.end, "sortOrder", i, "updatedAt", clock.Now())
	}
	return out, nil
}

// Update is updatePreferences. It returns nil when a newer edit is stored.
func Update(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Preferences, error) {
	data, invalid := zod.ParseInto[*js.Object]("preferencesUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}

	// The settings span several tables, so the version of the preferences row
	// decides about the whole update.
	if at := lww.Clamp(editedAt); at != nil {
		stored, err := db.One[*time.Time](ctx, app.DB(), db.F("select updated_at from user_preferences where user_id = ?", userID))
		if err != nil {
			return nil, err
		}
		if stored != nil && *stored != nil && (*stored).After(*at) {
			return nil, nil
		}
	}
	stamp := lww.Stamp(editedAt)

	locale, hasLocale := data.Lookup("locale")
	inputs, hasTimeframes := data.Lookup("favoriteMealTimeframes")
	prefs := data.Clone()
	prefs.Delete("locale")
	prefs.Delete("favoriteMealTimeframes")
	// The column is NOT NULL; null means "back to the default".
	if v, ok := prefs.Lookup("waterGoalMl"); ok && v == nil {
		prefs.Set("waterGoalMl", float64(defaultWaterGoalMl))
	}
	if err := syncDayDetailVisibility(ctx, userID, prefs); err != nil {
		return nil, err
	}
	var rows []*js.Object
	if hasTimeframes {
		var list []timeframeInput
		if err := zod.Decode(inputs, &list); err != nil {
			return nil, err
		}
		var err error
		if rows, err = timeframeRows(ctx, userID, list); err != nil {
			return nil, err
		}
	}

	// A failed statement is a 500 here: the original looks for the PostgreSQL code
	// on Drizzle's wrapper, which has none, so its 409s are never answered.
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if hasLocale {
			if _, err := db.Exec(ctx, tx, db.F("update users set ? where id = ?",
				db.UpdateSet(db.Users, js.NewObject("locale", locale, "updatedAt", clock.Now())), userID)); err != nil {
				return err
			}
		}
		if hasTimeframes {
			if _, err := db.Exec(ctx, tx, db.F("delete from favorite_meal_timeframes where user_id = ?", userID)); err != nil {
				return err
			}
			if len(rows) > 0 {
				if _, err := db.Exec(ctx, tx, db.InsertInto(db.FavoriteMealTimeframes, rows...)); err != nil {
					return err
				}
			}
		}
		if prefs.Len() > 0 {
			row := js.NewObject("userId", userID).Assign(prefs).Set("updatedAt", stamp)
			set := prefs.Clone().Set("updatedAt", stamp)
			_, err := db.Exec(ctx, tx, db.InsertInto(db.UserPreferences, row).Append(
				db.F("on conflict (user_id) do update set ?", db.UpdateSet(db.UserPreferences, set))))
			return err
		}
		existing, err := db.One[string](ctx, tx, db.F("select user_id from user_preferences where user_id = ?", userID))
		if err != nil || existing != nil {
			return err
		}
		_, err = db.Exec(ctx, tx, db.InsertInto(db.UserPreferences, js.NewObject("userId", userID, "updatedAt", stamp)))
		return err
	})
	if err != nil {
		return nil, err
	}

	full, err := Get(ctx, userID)
	if err == nil && full == nil {
		return nil, errors.New("Failed to load updated preferences")
	}
	return full, err
}
