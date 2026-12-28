package stats

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

// The nutrient data for adequacy work covers every nutrient with a reference
// value and is read per entry, so that one query serves both the daily series and
// the foods behind each nutrient.

// rdaKeys are the reference nutrients in the order of the reference table.
var rdaKeys = func() []string {
	keys := make([]string, len(analytics.RDAValues))
	for i, r := range analytics.RDAValues {
		keys[i] = r.NutrientKey
	}
	return keys
}()

var nutrientColumns = func() map[string]string {
	columns := map[string]string{"calories": "calories", "protein": "protein", "carbs": "carbs", "fat": "fat", "fiber": "fiber"}
	for _, def := range nutrients.All {
		columns[def.Key] = def.DBColumn
	}
	return columns
}()

// extendedKeys are the reference nutrients held in the nullable columns: all but
// fiber.
var extendedKeys = slices.DeleteFunc(slices.Clone(rdaKeys), func(key string) bool { return key == "fiber" })

// recipeRdaCTE follows RecipeMacrosCTE in a `with`.
func recipeRdaCTE(userID string) db.Frag {
	columns := []db.Frag{db.Raw("recipe_ingredients.recipe_id")}
	for _, key := range extendedKeys {
		column := nutrientColumns[key]
		columns = append(columns, db.F("SUM(foods."+column+" * ? / NULLIF(foods.serving_size, 0)) / NULLIF(recipes.total_servings, 0) as rn_"+column,
			foods.ConvertedIngredientQuantity()))
	}
	return db.F(`, recipe_rda as (
		select ?
		from recipe_ingredients
		inner join foods on foods.id = recipe_ingredients.food_id
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		where recipes.user_id = ?
		group by recipe_ingredients.recipe_id, recipes.total_servings)`, db.Join(", ", columns...), userID)
}

// RdaEntry is a diary entry with every reference nutrient, already multiplied by
// the servings. A nutrient nothing carried a value for is missing from Nutrients.
type RdaEntry struct {
	Date     string
	MealType string
	EatenAt  string
	FoodID   *string
	RecipeID *string
	FoodName string
	Calories float64
	Protein  float64
	Servings float64
	// Supplement says that a supplement log wrote the entry, or that its food
	// backs a supplement.
	Supplement bool
	Nutrients  map[string]float64
}

func text(v any) *string {
	if s, ok := v.(string); ok {
		return &s
	}
	return nil
}

func amount(v any) float64 {
	f, _ := v.(float64)
	return f
}

// RdaEntries is getRdaNutrientEntries.
func RdaEntries(ctx context.Context, userID, startDate, endDate string) ([]RdaEntry, error) {
	columns := []db.Frag{db.Raw("food_entries.date"), db.Raw("food_entries.meal_type"), db.Raw("food_entries.eaten_at"),
		db.Raw("food_entries.servings"), db.Raw("food_entries.food_id"), db.Raw("food_entries.recipe_id"),
		db.F("? as eaten", ownership.IsEatenEntry()),
		db.Raw("COALESCE(foods.name, recipes.name, food_entries.quick_name, 'Unknown') as food_name"),
		db.Raw(caloriesExpr + " as calories"), db.Raw(proteinExpr + " as protein")}
	for _, key := range extendedKeys {
		column := nutrientColumns[key]
		columns = append(columns, db.F("COALESCE(foods."+column+", recipe_rda.rn_"+column+
			", (food_entries.quick_nutrients->>?)::real) * food_entries.servings as rv_"+column, key))
	}
	columns = append(columns, db.Raw(fiberExpr+" as rv_fiber"))
	rows, err := db.All[*js.Object](ctx, app.DB(), db.F(`? ?
		select ?
		from food_entries
		left join foods on food_entries.food_id = foods.id
		left join recipes on recipes.id = food_entries.recipe_id
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		left join recipe_rda on recipe_rda.recipe_id = food_entries.recipe_id
		where ?
		order by food_entries.date asc, food_entries.eaten_at asc`,
		foods.RecipeMacrosCTE(userID), recipeRdaCTE(userID), db.Join(", ", columns...), entriesInRange(userID, startDate, endDate)))
	if err != nil {
		return nil, err
	}
	out := make([]RdaEntry, len(rows))
	for i, row := range rows {
		values := map[string]float64{}
		for _, key := range rdaKeys {
			if v, ok := row.Get("rv_" + nutrientColumns[key]).(float64); ok {
				values[key] = v
			}
		}
		date, _ := row.Get("date").(string)
		mealType, _ := row.Get("meal_type").(string)
		name, _ := row.Get("food_name").(string)
		eatenAt, _ := row.Get("eaten_at").(time.Time)
		eaten, isBool := row.Get("eaten").(bool)
		out[i] = RdaEntry{
			Date: date, MealType: mealType, EatenAt: js.ISOString(eatenAt),
			FoodID: text(row.Get("food_id")), RecipeID: text(row.Get("recipe_id")), FoodName: name,
			Calories: amount(row.Get("calories")), Protein: amount(row.Get("protein")), Servings: amount(row.Get("servings")),
			Supplement: isBool && !eaten, Nutrients: values,
		}
	}
	return out, nil
}

// ReferenceSettings are what a reference comparison needs from the preferences.
type ReferenceSettings struct {
	// BiologicalSex is "male", "female" or "" for unknown.
	BiologicalSex    string
	ReferenceSet     string
	CustomReferences *js.Object
}

// NutrientReferenceSettings is getNutrientReferenceSettings.
func NutrientReferenceSettings(ctx context.Context, userID string) (ReferenceSettings, error) {
	out := ReferenceSettings{ReferenceSet: analytics.DefaultNutrientReferenceSet}
	prefs, err := preferences.Get(ctx, userID)
	if err != nil || prefs == nil {
		return out, err
	}
	if sex := prefs.BiologicalSex; sex != nil && (*sex == "male" || *sex == "female") {
		out.BiologicalSex = *sex
	}
	out.ReferenceSet = analytics.NutrientReferenceSet(prefs.NutrientReferenceSet)
	out.CustomReferences, _ = prefs.CustomNutrientReferences.(*js.Object)
	return out, nil
}

// Candidate is a food, recipe or catalog entry that carries a requested nutrient.
type Candidate struct {
	Kind               string  `json:"kind"`
	ID                 string  `json:"id"`
	Name               string  `json:"name"`
	Brand              *string `json:"brand"`
	ServingSize        float64 `json:"servingSize"`
	ServingUnit        string  `json:"servingUnit"`
	CaloriesPerServing float64 `json:"caloriesPerServing"`
	// Amounts are per serving, each in its nutrient's unit, nil where unknown.
	Amounts        *js.Object `json:"amounts"`
	IsFavorite     bool       `json:"isFavorite"`
	TimesLogged    int        `json:"timesLogged"`
	LastLoggedDate *string    `json:"lastLoggedDate"`
}

type CandidateOptions struct {
	Keys []string
	// ExcludeFoods and ExcludeRecipes are includeFoods and includeRecipes set to
	// false.
	ExcludeFoods, ExcludeRecipes bool
	// CatalogQuery is a name search in the granted catalog, which has no results
	// without one.
	CatalogQuery string
	// LimitPerSource is 50 when nil.
	LimitPerSource *int
}

type logStat struct {
	times int
	last  *string
}

func logCounts(ctx context.Context, userID string) (byFood, byRecipe map[string]logStat, err error) {
	rows, err := db.All[struct {
		FoodID         *string `db:"food_id"`
		RecipeID       *string `db:"recipe_id"`
		TimesLogged    int     `db:"times_logged"`
		LastLoggedDate *string `db:"last_logged_date"`
	}](ctx, app.DB(), db.F(`
		select food_id, recipe_id, COUNT(*)::int as times_logged, MAX(food_entries.date) as last_logged_date
		from food_entries where food_entries.user_id = ?
		group by food_entries.food_id, food_entries.recipe_id`, userID))
	if err != nil {
		return nil, nil, err
	}
	byFood, byRecipe = map[string]logStat{}, map[string]logStat{}
	for _, r := range rows {
		stat := logStat{r.TimesLogged, r.LastLoggedDate}
		if r.FoodID != nil {
			byFood[*r.FoodID] = stat
		}
		if r.RecipeID != nil {
			byRecipe[*r.RecipeID] = stat
		}
	}
	return byFood, byRecipe, nil
}

func candidate(kind string, row *js.Object, keys []string, column func(key string) string, stats map[string]logStat) Candidate {
	id, _ := row.Get("id").(string)
	name, _ := row.Get("name").(string)
	amounts := js.NewObject()
	for _, key := range keys {
		var value any
		if v, ok := row.Get(column(key)).(float64); ok {
			value = v
		}
		amounts.Set(key, value)
	}
	unit, _ := row.Get("serving_unit").(string)
	favorite, _ := row.Get("is_favorite").(bool)
	stat := stats[id]
	return Candidate{
		Kind: kind, ID: id, Name: name, Brand: text(row.Get("brand")),
		ServingSize: amount(row.Get("serving_size")), ServingUnit: unit,
		CaloriesPerServing: amount(row.Get("calories")), Amounts: amounts,
		IsFavorite: favorite, TimesLogged: stat.times, LastLoggedDate: stat.last,
	}
}

func carries(table string, keys []string) db.Frag {
	conditions := make([]db.Frag, len(keys))
	for i, key := range keys {
		conditions[i] = db.Raw(table + "." + nutrientColumns[key] + " is not null")
	}
	return db.Or(conditions...)
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`)

// NutrientCandidates is getNutrientCandidates: the pool the scoring ranks.
func NutrientCandidates(ctx context.Context, userID string, o CandidateOptions) ([]Candidate, error) {
	var keys []string
	for _, key := range o.Keys {
		if slices.Contains(rdaKeys, key) && !slices.Contains(keys, key) {
			keys = append(keys, key)
		}
	}
	candidates := []Candidate{}
	if len(keys) == 0 {
		return candidates, nil
	}
	limit := 50
	if o.LimitPerSource != nil {
		limit = *o.LimitPerSource
	}
	byFood, byRecipe, err := logCounts(ctx, userID)
	if err != nil {
		return nil, err
	}
	query := func(f db.Frag) ([]*js.Object, error) { return db.All[*js.Object](ctx, app.DB(), f) }
	plain := func(key string) string { return nutrientColumns[key] }
	selected := func(table string) db.Frag {
		columns := make([]db.Frag, len(keys))
		for i, key := range keys {
			columns[i] = db.Raw(table + "." + nutrientColumns[key])
		}
		return db.Join(", ", columns...)
	}

	if !o.ExcludeFoods {
		rows, err := query(db.F(`
			select id, name, brand, serving_size, serving_unit, calories, is_favorite, ?
			from foods
			where (foods.user_id = ? and foods.kind = ? and ?)
			limit ?`, selected("foods"), userID, "food", carries("foods", keys), limit))
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			candidates = append(candidates, candidate("food", row, keys, plain, byFood))
		}
	}

	if !o.ExcludeRecipes {
		alias := func(key string) string {
			if key == "fiber" {
				return "rc_fiber"
			}
			return "rn_" + nutrientColumns[key]
		}
		columns := make([]db.Frag, len(keys))
		for i, key := range keys {
			if key == "fiber" {
				columns[i] = db.Raw("recipe_macros.rm_fiber as rc_fiber")
			} else {
				columns[i] = db.Raw("recipe_rda.rn_" + nutrientColumns[key])
			}
		}
		rows, err := query(db.F(`? ?
			select recipes.id, recipes.name, recipes.is_favorite, COALESCE(recipe_macros.rm_calories, 0) as calories, ?
			from recipes
			inner join recipe_macros on recipe_macros.recipe_id = recipes.id
			inner join recipe_rda on recipe_rda.recipe_id = recipes.id
			where recipes.user_id = ?
			limit ?`, foods.RecipeMacrosCTE(userID), recipeRdaCTE(userID), db.Join(", ", columns...), userID, limit))
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			c := candidate("recipe", row, keys, alias, byRecipe)
			c.ServingSize, c.ServingUnit = 1, "serving"
			candidates = append(candidates, c)
		}
	}

	if search := js.Trim(o.CatalogQuery); search != "" {
		pattern := "%" + likeEscaper.Replace(search) + "%"
		rows, err := query(db.F(`
			select catalog_foods.id, catalog_foods.name, catalog_foods.brand, catalog_foods.serving_size,
				catalog_foods.serving_unit, catalog_foods.calories, ?
			from catalog_foods
			inner join catalog_datasets on catalog_datasets.id = catalog_foods.dataset_id
			inner join catalog_access on (catalog_access.dataset_id = catalog_datasets.id and catalog_access.user_id = ?)
			where (catalog_foods.name ILIKE ? and ?)
			order by catalog_datasets.priority asc, catalog_foods.name asc
			limit ?`, selected("catalog_foods"), userID, pattern, carries("catalog_foods", keys), limit))
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			candidates = append(candidates, candidate("catalog", row, keys, plain, nil))
		}
	}
	return candidates, nil
}
