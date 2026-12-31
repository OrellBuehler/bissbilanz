package stats

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

// The extended nutrients of these answers, in their order.
var extendedNutrients = []struct{ key, column string }{
	{"omega3", "omega3"}, {"omega6", "omega6"}, {"sodium", "sodium"}, {"caffeine", "caffeine"},
	{"saturatedFat", "saturated_fat"}, {"transFat", "trans_fat"}, {"vitaminC", "vitamin_c"},
	{"vitaminD", "vitamin_d"}, {"vitaminE", "vitamin_e"}, {"alcohol", "alcohol"}, {"addedSugars", "added_sugars"},
}

// recipeExtendedCTE follows RecipeMacrosCTE in a `with`.
func recipeExtendedCTE() db.Frag {
	columns := []db.Frag{db.Raw("recipe_ingredients.recipe_id")}
	for _, n := range extendedNutrients {
		columns = append(columns, db.F("SUM(foods."+n.column+" * ? / NULLIF(foods.serving_size, 0)) / NULLIF(recipes.total_servings, 0) as re_"+n.column,
			foods.ConvertedIngredientQuantity()))
	}
	return db.F(`, recipe_extended as (
		select ?
		from recipe_ingredients
		inner join foods on foods.id = recipe_ingredients.food_id
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		group by recipe_ingredients.recipe_id, recipes.total_servings)`, db.Join(", ", columns...))
}

func perEntry(column, quick string) string {
	return "COALESCE(foods." + column + ", recipe_macros.rm_" + column + ", food_entries." + quick + ", 0) * food_entries.servings"
}

var (
	caloriesExpr = perEntry("calories", "quick_calories")
	proteinExpr  = perEntry("protein", "quick_protein")
	carbsExpr    = perEntry("carbs", "quick_carbs")
	fatExpr      = perEntry("fat", "quick_fat")
	fiberExpr    = perEntry("fiber", "quick_fiber")
)

func nutrientValue(key, column string) db.Frag {
	return db.F("COALESCE(foods."+column+", recipe_extended.re_"+column+", (food_entries.quick_nutrients->>?)::real)", key)
}

// coverage is the calorie weighted share of a day's food that carried a value,
// with the share of the entries on a day without calories.
func coverage(key, column string) db.Frag {
	value := nutrientValue(key, column)
	return db.F(`COALESCE(
		SUM(CASE WHEN ? IS NOT NULL THEN `+caloriesExpr+` ELSE 0 END) / NULLIF(SUM(`+caloriesExpr+`), 0),
		SUM(CASE WHEN ? IS NOT NULL THEN 1 ELSE 0 END)::float / COUNT(*)
	)`, value, value)
}

func inRange(table, column, userID, startDate, endDate string) db.Frag {
	return db.F("("+table+".user_id = ? and "+table+"."+column+" >= ? and "+table+"."+column+" <= ?)", userID, startDate, endDate)
}

func entriesInRange(userID, startDate, endDate string) db.Frag {
	return inRange("food_entries", "date", userID, startDate, endDate)
}

type WeightFoodPoint struct {
	Date      string   `json:"date"`
	Calories  *float64 `json:"calories"`
	WeightKg  *float64 `json:"weightKg"`
	MovingAvg *float64 `json:"movingAvg"`
}

// WeightFoodSeries is getWeightFoodSeries.
func WeightFoodSeries(ctx context.Context, userID, startDate, endDate string) ([]WeightFoodPoint, error) {
	calories, err := db.All[struct {
		Date     string  `db:"date"`
		Calories float64 `db:"calories"`
	}](ctx, app.DB(), db.F(`?
		select food_entries.date, COALESCE(SUM(`+caloriesExpr+`), 0) as calories
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		where ?
		group by food_entries.date
		order by food_entries.date asc`, foods.RecipeMacrosCTE(userID), entriesInRange(userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}
	weights, err := db.All[struct {
		EntryDate string  `db:"entry_date"`
		WeightKg  float64 `db:"weight_kg"`
	}](ctx, app.DB(), db.F(`
		select entry_date, weight_kg from weight_entries where ? order by weight_entries.entry_date asc`,
		inRange("weight_entries", "entry_date", userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}

	byDate := map[string]*WeightFoodPoint{}
	all := []string{}
	at := func(date string) *WeightFoodPoint {
		p := byDate[date]
		if p == nil {
			p = &WeightFoodPoint{Date: date}
			byDate[date] = p
			all = append(all, date)
		}
		return p
	}
	for _, r := range calories {
		at(r.Date).Calories = &r.Calories
	}
	for _, r := range weights {
		at(r.EntryDate).WeightKg = &r.WeightKg
	}
	slices.SortFunc(all, js.Compare)
	series := make([]WeightFoodPoint, len(all))
	days := make([]float64, len(all))
	for i, date := range all {
		series[i] = *byDate[date]
		days[i] = js.ParseNumber("NaN")
		if t, ok := dates.Parse(date); ok {
			days[i] = js.Millis(t)
		}
	}
	for i := range series {
		windowStart := days[i] - 6*86_400_000
		sum, n := 0.0, 0
		for j := i; j >= 0; j-- {
			if days[j] < windowStart {
				break
			}
			if w := series[j].WeightKg; w != nil {
				sum += *w
				n++
			}
		}
		if n > 0 {
			average := sum / float64(n)
			series[i].MovingAvg = &average
		}
	}
	return series, nil
}

type DailyNutrients struct {
	Date                 string   `json:"date" db:"date"`
	Calories             float64  `json:"calories" db:"calories"`
	Protein              float64  `json:"protein" db:"protein"`
	Carbs                float64  `json:"carbs" db:"carbs"`
	Fat                  float64  `json:"fat" db:"fat"`
	Fiber                float64  `json:"fiber" db:"fiber"`
	Omega3               *float64 `json:"omega3" db:"omega3"`
	Omega6               *float64 `json:"omega6" db:"omega6"`
	Sodium               *float64 `json:"sodium" db:"sodium"`
	Caffeine             *float64 `json:"caffeine" db:"caffeine"`
	SaturatedFat         *float64 `json:"saturatedFat" db:"saturated_fat"`
	TransFat             *float64 `json:"transFat" db:"trans_fat"`
	VitaminC             *float64 `json:"vitaminC" db:"vitamin_c"`
	VitaminD             *float64 `json:"vitaminD" db:"vitamin_d"`
	VitaminE             *float64 `json:"vitaminE" db:"vitamin_e"`
	Alcohol              *float64 `json:"alcohol" db:"alcohol"`
	AddedSugars          *float64 `json:"addedSugars" db:"added_sugars"`
	Omega3Coverage       float64  `json:"omega3Coverage" db:"omega3_coverage"`
	Omega6Coverage       float64  `json:"omega6Coverage" db:"omega6_coverage"`
	SodiumCoverage       float64  `json:"sodiumCoverage" db:"sodium_coverage"`
	CaffeineCoverage     float64  `json:"caffeineCoverage" db:"caffeine_coverage"`
	SaturatedFatCoverage float64  `json:"saturatedFatCoverage" db:"saturated_fat_coverage"`
	TransFatCoverage     float64  `json:"transFatCoverage" db:"trans_fat_coverage"`
	VitaminCCoverage     float64  `json:"vitaminCCoverage" db:"vitamin_c_coverage"`
	VitaminDCoverage     float64  `json:"vitaminDCoverage" db:"vitamin_d_coverage"`
	VitaminECoverage     float64  `json:"vitaminECoverage" db:"vitamin_e_coverage"`
	AlcoholCoverage      float64  `json:"alcoholCoverage" db:"alcohol_coverage"`
	AddedSugarsCoverage  float64  `json:"addedSugarsCoverage" db:"added_sugars_coverage"`
}

// DailyNutrientTotals is getDailyNutrientTotals.
func DailyNutrientTotals(ctx context.Context, userID, startDate, endDate string) ([]DailyNutrients, error) {
	columns := []db.Frag{db.Raw("food_entries.date")}
	for _, m := range []struct{ name, expr string }{
		{"calories", caloriesExpr}, {"protein", proteinExpr}, {"carbs", carbsExpr}, {"fat", fatExpr}, {"fiber", fiberExpr},
	} {
		columns = append(columns, db.Raw("COALESCE(SUM("+m.expr+"), 0) as "+m.name))
	}
	for _, n := range extendedNutrients {
		columns = append(columns, db.F("SUM(? * food_entries.servings) as "+n.column, nutrientValue(n.key, n.column)))
	}
	for _, n := range extendedNutrients {
		columns = append(columns, db.F("? as "+n.column+"_coverage", coverage(n.key, n.column)))
	}
	return db.All[DailyNutrients](ctx, app.DB(), db.F(`? ?
		select ?
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		left join recipe_extended on recipe_extended.recipe_id = food_entries.recipe_id
		where ?
		group by food_entries.date
		order by food_entries.date asc`,
		foods.RecipeMacrosCTE(userID), recipeExtendedCTE(), db.Join(", ", columns...), entriesInRange(userID, startDate, endDate)))
}

type MealTimingEntry struct {
	Date     string    `json:"date" db:"date"`
	MealType string    `json:"mealType" db:"meal_type"`
	EatenAt  time.Time `json:"eatenAt" db:"eaten_at"`
	FoodID   *string   `json:"foodId" db:"food_id"`
	RecipeID *string   `json:"recipeId" db:"recipe_id"`
	Calories float64   `json:"calories" db:"calories"`
	FoodName string    `json:"foodName" db:"food_name"`
	// Supplement is read as "eaten" and turned around.
	Supplement bool `json:"supplement" db:"eaten"`
}

// MealTiming is getMealTimingData.
func MealTiming(ctx context.Context, userID, startDate, endDate string) ([]MealTimingEntry, error) {
	rows, err := db.All[MealTimingEntry](ctx, app.DB(), db.F(`?
		select food_entries.date, food_entries.meal_type, food_entries.eaten_at, food_entries.food_id,
			food_entries.recipe_id, `+caloriesExpr+` as calories,
			COALESCE(foods.name, food_entries.quick_name, 'Unknown') as food_name, ? as eaten
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		where ?
		order by food_entries.date asc, food_entries.eaten_at asc`,
		foods.RecipeMacrosCTE(userID), ownership.IsEatenEntry(), entriesInRange(userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].Supplement = !rows[i].Supplement
	}
	return rows, nil
}

type SleepFoodDay struct {
	Date                 string   `json:"date"`
	EveningCalories      *float64 `json:"eveningCalories"`
	SleepDurationMinutes int      `json:"sleepDurationMinutes"`
	SleepQuality         float64  `json:"sleepQuality"`
}

// SleepFoodCorrelation is getSleepFoodCorrelationData; an empty zone is the
// user's own.
func SleepFoodCorrelation(ctx context.Context, userID, startDate, endDate, zone string) ([]SleepFoodDay, error) {
	if zone == "" {
		var err error
		if zone, err = preferences.UserTimeZone(ctx, userID); err != nil {
			return nil, err
		}
	}
	evening, err := db.All[struct {
		Date     string    `db:"date"`
		Calories float64   `db:"calories"`
		EatenAt  time.Time `db:"eaten_at"`
	}](ctx, app.DB(), db.F(`?
		select food_entries.date, `+caloriesExpr+` as calories, food_entries.eaten_at
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		where (food_entries.user_id = ? and food_entries.date >= ? and food_entries.date <= ?
			and EXTRACT(HOUR FROM food_entries.eaten_at AT TIME ZONE ?) >= 17)
		order by food_entries.date asc`, foods.RecipeMacrosCTE(userID), userID, startDate, endDate, zone))
	if err != nil {
		return nil, err
	}
	sleep, err := db.All[struct {
		EntryDate       string  `db:"entry_date"`
		DurationMinutes int     `db:"duration_minutes"`
		Quality         float64 `db:"quality"`
	}](ctx, app.DB(), db.F(`
		select entry_date, duration_minutes, quality from sleep_entries where ? order by sleep_entries.entry_date asc`,
		inRange("sleep_entries", "entry_date", userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}
	byDate := map[string]float64{}
	for _, r := range evening {
		byDate[r.Date] += r.Calories
	}
	result := make([]SleepFoodDay, len(sleep))
	for i, r := range sleep {
		before, err := shift(r.EntryDate, -1)
		if err != nil {
			return nil, err
		}
		result[i] = SleepFoodDay{Date: r.EntryDate, SleepDurationMinutes: r.DurationMinutes, SleepQuality: r.Quality}
		if calories, ok := byDate[before]; ok {
			result[i].EveningCalories = &calories
		}
	}
	return result, nil
}

type ExtendedEntry struct {
	Date         string    `json:"date" db:"date"`
	MealType     string    `json:"mealType" db:"meal_type"`
	EatenAt      time.Time `json:"eatenAt" db:"eaten_at"`
	FoodID       *string   `json:"foodId" db:"food_id"`
	RecipeID     *string   `json:"recipeId" db:"recipe_id"`
	FoodName     string    `json:"foodName" db:"food_name"`
	Calories     float64   `json:"calories" db:"calories"`
	Protein      float64   `json:"protein" db:"protein"`
	Carbs        float64   `json:"carbs" db:"carbs"`
	Fat          float64   `json:"fat" db:"fat"`
	Fiber        float64   `json:"fiber" db:"fiber"`
	NovaGroup    *int      `json:"novaGroup" db:"nova_group"`
	Omega3       *float64  `json:"omega3" db:"omega3"`
	Omega6       *float64  `json:"omega6" db:"omega6"`
	Sodium       *float64  `json:"sodium" db:"sodium"`
	Caffeine     *float64  `json:"caffeine" db:"caffeine"`
	SaturatedFat *float64  `json:"saturatedFat" db:"saturated_fat"`
	TransFat     *float64  `json:"transFat" db:"trans_fat"`
	VitaminC     *float64  `json:"vitaminC" db:"vitamin_c"`
	VitaminD     *float64  `json:"vitaminD" db:"vitamin_d"`
	VitaminE     *float64  `json:"vitaminE" db:"vitamin_e"`
	Alcohol      *float64  `json:"alcohol" db:"alcohol"`
	AddedSugars  *float64  `json:"addedSugars" db:"added_sugars"`
}

// ExtendedNutrientEntries is getExtendedNutrientEntries.
func ExtendedNutrientEntries(ctx context.Context, userID, startDate, endDate string) ([]ExtendedEntry, error) {
	columns := []db.Frag{db.Raw(strings.Join([]string{
		"food_entries.date", "food_entries.meal_type", "food_entries.eaten_at", "food_entries.food_id", "food_entries.recipe_id",
		"COALESCE(foods.name, food_entries.quick_name, 'Unknown') as food_name",
		caloriesExpr + " as calories", proteinExpr + " as protein", carbsExpr + " as carbs", fatExpr + " as fat",
		fiberExpr + " as fiber", "foods.nova_group as nova_group",
	}, ", "))}
	for _, n := range extendedNutrients {
		columns = append(columns, db.F("? * food_entries.servings as "+n.column, nutrientValue(n.key, n.column)))
	}
	return db.All[ExtendedEntry](ctx, app.DB(), db.F(`? ?
		select ?
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		left join recipe_extended on recipe_extended.recipe_id = food_entries.recipe_id
		where ?
		order by food_entries.date asc, food_entries.eaten_at asc`,
		foods.RecipeMacrosCTE(userID), recipeExtendedCTE(), db.Join(", ", columns...), entriesInRange(userID, startDate, endDate)))
}

type DiversityEntry struct {
	Date      string  `json:"date" db:"date"`
	FoodID    *string `json:"foodId" db:"food_id"`
	RecipeID  *string `json:"recipeId" db:"recipe_id"`
	FoodName  string  `json:"foodName" db:"food_name"`
	NovaGroup *int    `json:"novaGroup" db:"nova_group"`
}

// FoodDiversity is getFoodDiversityData.
func FoodDiversity(ctx context.Context, userID, startDate, endDate string) ([]DiversityEntry, error) {
	return db.All[DiversityEntry](ctx, app.DB(), db.F(`
		select food_entries.date, food_entries.food_id, food_entries.recipe_id,
			COALESCE(foods.name, food_entries.quick_name, 'Unknown') as food_name, foods.nova_group as nova_group
		from food_entries
		left join foods on food_entries.food_id = foods.id
		where (food_entries.user_id = ? and food_entries.date >= ? and food_entries.date <= ? and ?)
		order by food_entries.date asc`, userID, startDate, endDate, ownership.IsEatenEntry()))
}
