// Package account is a user's data as a whole: the archive they download and
// the files they restore it from.
package account

import (
	"context"
	"errors"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/schedule"
	"github.com/OrellBuehler/bissbilanz/backend/internal/supplements"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zipfile"
)

const (
	exportFormatVersion = 1
	pageSize            = 500
)

const readme = `Bissbilanz data export
======================

bissbilanz.json   Complete export of your data (canonical, machine-readable).
                  Contains every record with IDs and relations intact.
csv/              The same data as spreadsheet-friendly CSV files.
                  food-entries.csv is denormalized: each row carries the food
                  name and the calories/macros computed for that entry.
                  training-sets.csv has one row per set of every workout.
images/           Your uploaded food, recipe, recipe step, meal and chat photos.

All times are ISO 8601 (UTC). CSV files are UTF-8 with BOM, comma-separated.
`

// csvCell is csvEscape.
func csvCell(value any) string {
	var text string
	switch v := value.(type) {
	case nil, js.Undefined:
		return ""
	case time.Time:
		text = js.ISOString(v)
	case bool:
		text = strconv.FormatBool(v)
	case float64:
		text = js.NumberString(v)
	case string:
		text = v
	}
	if strings.ContainsAny(text, "\",\n\r") {
		return `"` + strings.ReplaceAll(text, `"`, `""`) + `"`
	}
	return text
}

func csvLines(rows [][]any) string {
	var b strings.Builder
	for _, row := range rows {
		for i, value := range row {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(csvCell(value))
		}
		b.WriteString("\r\n")
	}
	return b.String()
}

// toCSV is toCsv; the byte order mark lets spreadsheets find the encoding.
func toCSV(headers []string, rows [][]any) string {
	head := make([]any, len(headers))
	for i, h := range headers {
		head[i] = h
	}
	return "\uFEFF" + csvLines(append([][]any{head}, rows...))
}

// csvPage collects the lines of a page of rows.
type csvPage struct {
	file  *zipfile.Entry
	lines strings.Builder
}

func (p *csvPage) add(rows [][]any) { p.lines.WriteString(csvLines(rows)) }

func (p *csvPage) write() error {
	_, err := p.file.WriteString(p.lines.String())
	p.lines.Reset()
	return err
}

func nothing() error { return nil }

func rowsOf(list []*js.Object, row func(*js.Object) []any) [][]any {
	out := make([][]any, len(list))
	for i, item := range list {
		out[i] = row(item)
	}
	return out
}

func fields(keys ...string) func(*js.Object) []any {
	return func(item *js.Object) []any {
		out := make([]any, len(keys))
		for i, key := range keys {
			out[i] = item.Get(key)
		}
		return out
	}
}

// joined is value?.join(';').
func joined(value any) any {
	list, ok := value.([]any)
	if !ok {
		return nil
	}
	parts := make([]string, len(list))
	for i, item := range list {
		switch v := item.(type) {
		case string:
			parts[i] = v
		case float64:
			parts[i] = js.NumberString(v)
		}
	}
	return strings.Join(parts, ";")
}

func text(value any) string {
	s, _ := value.(string)
	return s
}

func imageName(url any) any {
	if s := text(url); strings.HasPrefix(s, "/uploads/") {
		return "images/" + path.Base(s)
	}
	return nil
}

// jsonFile writes one JSON object field by field, laid out like
// JSON.stringify(value, null, '\t').
type jsonFile struct {
	entry  *zipfile.Entry
	fields int
}

func (f *jsonFile) key(name string) string {
	separator := "{"
	if f.fields > 0 {
		separator = ","
	}
	f.fields++
	return separator + "\n\t" + string(js.Stringify(name)) + ": "
}

func (f *jsonFile) field(name string, value any) error {
	_, err := f.entry.Write(js.AppendIndented([]byte(f.key(name)), value, "\t", "\t"))
	return err
}

// rows is field for a list of rows.
func (f *jsonFile) rows(name string, rows []*js.Object) error {
	list := make([]any, len(rows))
	for i, row := range rows {
		list[i] = row
	}
	return f.field(name, list)
}

// pages writes the rows behind ids as an array, in the order of ids. The archive
// gets pageSize rows at a time; read at once are only step of them, because a row
// takes several times the memory of its text. each sees them before that text is
// written, and written is called after.
func (f *jsonFile) pages(name string, ids []string, step int, load func([]string) ([]*js.Object, error), each func([]*js.Object), written func() error) error {
	if _, err := f.entry.WriteString(f.key(name) + "["); err != nil {
		return err
	}
	count := 0
	for page := range slices.Chunk(ids, pageSize) {
		var b []byte
		for part := range slices.Chunk(page, step) {
			loaded, err := load(part)
			if err != nil {
				return err
			}
			byID := make(map[string]*js.Object, len(loaded))
			for _, row := range loaded {
				byID[text(row.Get("id"))] = row
			}
			rows := make([]*js.Object, 0, len(part))
			for _, id := range part {
				row, ok := byID[id]
				if !ok {
					continue
				}
				rows = append(rows, row)
				if count > 0 {
					b = append(b, ',')
				}
				count++
				b = js.AppendIndented(append(b, "\n\t\t"...), row, "\t\t", "\t")
			}
			each(rows)
		}
		if _, err := f.entry.Write(b); err != nil {
			return err
		}
		if err := written(); err != nil {
			return err
		}
	}
	end := "]"
	if count > 0 {
		end = "\n\t]"
	}
	_, err := f.entry.WriteString(end)
	return err
}

func (f *jsonFile) close() error {
	if _, err := f.entry.WriteString("\n}"); err != nil {
		return err
	}
	return f.entry.Close()
}

var entryCSVHeaders = []string{"date", "eaten_at", "meal", "name", "brand", "source", "servings", "calories", "protein", "carbs", "fat", "fiber", "notes"}

var foodCSVHeaders = slices.Concat(
	[]string{"name", "brand", "kind", "serving_size", "serving_unit", "calories", "protein", "carbs", "fat", "fiber"},
	nutrients.AllKeys,
	[]string{"barcode", "is_favorite", "rating", "rating_note", "nutri_score", "nova_group", "image", "created_at"},
)

var foodCSVKeys = slices.Concat(
	[]string{"name", "brand", "kind", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber"},
	nutrients.AllKeys,
	[]string{"barcode", "isFavorite", "rating", "ratingNote", "nutriScore", "novaGroup"},
)

func foodCSVRow(food *js.Object) []any {
	return append(fields(foodCSVKeys...)(food), imageName(food.Get("imageUrl")), food.Get("createdAt"))
}

func loadEntries(ctx context.Context, q db.Q, userID string, ids []string) ([]*js.Object, error) {
	return db.All[*js.Object](ctx, q, db.F(`? select
		food_entries.id as "id", food_entries.date as "date", food_entries.eaten_at as "eatenAt",
		food_entries.meal_type as "mealType", food_entries.servings as "servings", food_entries.notes as "notes",
		food_entries.food_id as "foodId", food_entries.recipe_id as "recipeId",
		food_entries.supplement_id as "supplementId", food_entries.planned_meal_id as "plannedMealId",
		food_entries.quick_name as "quickName", food_entries.quick_calories as "quickCalories",
		food_entries.quick_protein as "quickProtein", food_entries.quick_carbs as "quickCarbs",
		food_entries.quick_fat as "quickFat", food_entries.quick_fiber as "quickFiber",
		food_entries.quick_nutrients as "quickNutrients",
		COALESCE(food_entries.quick_name, foods.name, recipes.name) as "name", foods.brand as "brand",
		COALESCE(food_entries.quick_calories, foods.calories, recipe_macros.rm_calories) as "perServingCalories",
		COALESCE(food_entries.quick_protein, foods.protein, recipe_macros.rm_protein) as "perServingProtein",
		COALESCE(food_entries.quick_carbs, foods.carbs, recipe_macros.rm_carbs) as "perServingCarbs",
		COALESCE(food_entries.quick_fat, foods.fat, recipe_macros.rm_fat) as "perServingFat",
		COALESCE(food_entries.quick_fiber, foods.fiber, recipe_macros.rm_fiber) as "perServingFiber",
		food_entries.created_at as "createdAt", food_entries.updated_at as "updatedAt"
		from food_entries
		left join foods on food_entries.food_id = foods.id and foods.user_id = ?
		left join recipes on food_entries.recipe_id = recipes.id and recipes.user_id = ?
		left join recipe_macros on recipe_macros.recipe_id = food_entries.recipe_id
		where food_entries.user_id = ? and ?`,
		foods.RecipeMacrosCTE(userID), userID, userID, userID, db.In(db.Raw("food_entries.id"), ids)))
}

func entryCSVRow(entry *js.Object) []any {
	source := "quick"
	switch {
	case text(entry.Get("supplementId")) != "":
		source = "supplement"
	case text(entry.Get("recipeId")) != "":
		source = "recipe"
	case text(entry.Get("foodId")) != "":
		source = "food"
	}
	servings, _ := entry.Get("servings").(float64)
	total := func(key string) any {
		perServing, _ := entry.Get(key).(float64)
		return js.Round(perServing*servings*10) / 10
	}
	return []any{
		entry.Get("date"), entry.Get("eatenAt"), entry.Get("mealType"), entry.Get("name"), entry.Get("brand"),
		source, entry.Get("servings"),
		total("perServingCalories"), total("perServingProtein"), total("perServingCarbs"),
		total("perServingFat"), total("perServingFiber"), entry.Get("notes"),
	}
}

type imageSet struct {
	names []string
	seen  map[string]bool
}

func (s *imageSet) add(urls ...any) {
	for _, url := range urls {
		if u := text(url); strings.HasPrefix(u, "/uploads/") {
			if name := path.Base(u); !s.seen[name] {
				s.seen[name] = true
				s.names = append(s.names, name)
			}
		}
	}
}

func (s *imageSet) addList(urls any) {
	list, _ := urls.([]any)
	s.add(list...)
}

type exporter struct {
	ctx    context.Context
	tx     *db.Tx
	userID string
	add    zipfile.Add
	json   jsonFile
	images imageSet
}

func (x *exporter) open(name string) (*zipfile.Entry, error) { return x.add(name, false) }

func (x *exporter) file(name, content string) error {
	entry, err := x.open(name)
	if err != nil {
		return err
	}
	if _, err := entry.WriteString(content); err != nil {
		return err
	}
	return entry.Close()
}

func (x *exporter) csv(name string, headers []string, rows [][]any) error {
	return x.file("csv/"+name, toCSV(headers, rows))
}

func (x *exporter) query(f db.Frag) ([]*js.Object, error) {
	return db.All[*js.Object](x.ctx, x.tx, f)
}

// all is select().from(table) for the user, without the column userId.
func (x *exporter) all(t *db.Table, order string) ([]*js.Object, error) {
	stmt := db.F("select ? from "+t.Name+" where user_id = ?", t.ByKey("userId"), x.userID)
	if order != "" {
		stmt = stmt.Append(db.Raw("order by " + order))
	}
	return x.query(stmt)
}

// table writes such a list as a field and returns it.
func (x *exporter) table(field string, t *db.Table, order string) ([]*js.Object, error) {
	rows, err := x.all(t, order)
	if err != nil {
		return nil, err
	}
	return rows, x.json.rows(field, rows)
}

func (x *exporter) ids(f db.Frag) ([]string, error) { return db.All[string](x.ctx, x.tx, f) }

func first(rows []*js.Object) any {
	if len(rows) == 0 {
		return nil
	}
	return rows[0]
}

func namesByID(rows []*js.Object) map[string]any {
	out := make(map[string]any, len(rows))
	for _, row := range rows {
		out[text(row.Get("id"))] = row.Get("name")
	}
	return out
}

// write is writeData: the JSON and the CSV files. Big tables are read and
// written a page at a time.
func (x *exporter) write() error {
	entry, err := x.open("bissbilanz.json")
	if err != nil {
		return err
	}
	x.json = jsonFile{entry: entry}
	if err := x.json.field("formatVersion", exportFormatVersion); err != nil {
		return err
	}
	if err := x.json.field("exportedAt", js.ISOString(clock.Now())); err != nil {
		return err
	}

	profile, err := x.query(db.F(`select email as "email", name as "name", locale as "locale", created_at as "createdAt" from users where id = ?`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.field("profile", first(profile)); err != nil {
		return err
	}
	identities, err := x.query(db.F(`select provider as "provider", email as "email", created_at as "createdAt" from identities where user_id = ?`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("identities", identities); err != nil {
		return err
	}

	for _, step := range []func() error{x.foods, x.recipes, x.entries, x.supplements, x.days, x.planning, x.settings, x.assistant} {
		if err := step(); err != nil {
			return err
		}
	}
	return x.json.close()
}

func (x *exporter) foods() error {
	ids, err := x.ids(db.F("select id from foods where user_id = ? order by name asc, id asc", x.userID))
	if err != nil {
		return err
	}
	file, err := x.open("csv/foods.csv")
	if err != nil {
		return err
	}
	if _, err := file.WriteString(toCSV(foodCSVHeaders, nil)); err != nil {
		return err
	}
	lines := csvPage{file: file}
	err = x.json.pages("foods", ids, 100, func(part []string) ([]*js.Object, error) {
		return x.query(db.F("select ? from foods where user_id = ? and ?",
			db.Foods.ByKey("userId"), x.userID, db.In(db.Raw("foods.id"), part)))
	}, func(rows []*js.Object) {
		for _, food := range rows {
			x.images.add(food.Get("imageUrl"))
		}
		lines.add(rowsOf(rows, foodCSVRow))
	}, lines.write)
	if err != nil {
		return err
	}
	return file.Close()
}

func (x *exporter) recipes() error {
	recipes, err := x.all(db.Recipes, "name asc, id asc")
	if err != nil {
		return err
	}
	names := namesByID(recipes)
	for _, recipe := range recipes {
		x.images.add(recipe.Get("imageUrl"))
	}
	if err := x.json.rows("recipes", recipes); err != nil {
		return err
	}
	err = x.csv("recipes.csv",
		[]string{"name", "total_servings", "is_favorite", "rating", "rating_note", "cooked_weight_g", "image", "created_at"},
		rowsOf(recipes, func(recipe *js.Object) []any {
			return append(fields("name", "totalServings", "isFavorite", "rating", "ratingNote", "cookedWeight")(recipe),
				imageName(recipe.Get("imageUrl")), recipe.Get("createdAt"))
		}))
	if err != nil {
		return err
	}

	ingredients, err := x.query(db.F(`select recipe_ingredients.id as "id", recipe_ingredients.recipe_id as "recipeId",
		recipe_ingredients.food_id as "foodId", foods.name as "foodName", recipe_ingredients.quantity as "quantity",
		recipe_ingredients.serving_unit as "servingUnit", recipe_ingredients.sort_order as "sortOrder"
		from recipe_ingredients
		inner join recipes on recipes.id = recipe_ingredients.recipe_id
		inner join foods on foods.id = recipe_ingredients.food_id
		where recipes.user_id = ? order by recipe_ingredients.recipe_id asc, recipe_ingredients.sort_order asc`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("recipeIngredients", ingredients); err != nil {
		return err
	}
	err = x.csv("recipe-ingredients.csv", []string{"recipe", "food", "quantity", "serving_unit"},
		rowsOf(ingredients, func(row *js.Object) []any {
			return []any{names[text(row.Get("recipeId"))], row.Get("foodName"), row.Get("quantity"), row.Get("servingUnit")}
		}))
	if err != nil {
		return err
	}

	steps, err := x.query(db.F(`select recipe_steps.id as "id", recipe_steps.recipe_id as "recipeId",
		recipe_steps.sort_order as "sortOrder", recipe_steps.text as "text", recipe_steps.image_url as "imageUrl"
		from recipe_steps inner join recipes on recipes.id = recipe_steps.recipe_id
		where recipes.user_id = ? order by recipe_steps.recipe_id asc, recipe_steps.sort_order asc`, x.userID))
	if err != nil {
		return err
	}
	for _, step := range steps {
		x.images.add(step.Get("imageUrl"))
	}
	if err := x.json.rows("recipeSteps", steps); err != nil {
		return err
	}
	return x.csv("recipe-steps.csv", []string{"recipe", "step", "text", "image"},
		rowsOf(steps, func(row *js.Object) []any {
			order, _ := row.Get("sortOrder").(float64)
			return []any{names[text(row.Get("recipeId"))], order + 1, row.Get("text"), imageName(row.Get("imageUrl"))}
		}))
}

func (x *exporter) entries() error {
	ids, err := x.ids(db.F("select id from food_entries where user_id = ? order by date asc, eaten_at asc, id asc", x.userID))
	if err != nil {
		return err
	}
	file, err := x.open("csv/food-entries.csv")
	if err != nil {
		return err
	}
	if _, err := file.WriteString(toCSV(entryCSVHeaders, nil)); err != nil {
		return err
	}
	lines := csvPage{file: file}
	// Each of these queries adds up all recipes, so they are few.
	err = x.json.pages("entries", ids, pageSize, func(part []string) ([]*js.Object, error) {
		return loadEntries(x.ctx, x.tx, x.userID, part)
	}, func(rows []*js.Object) { lines.add(rowsOf(rows, entryCSVRow)) }, lines.write)
	if err != nil {
		return err
	}
	return file.Close()
}

func (x *exporter) supplements() error {
	stored, err := db.All[db.SupplementsRow](x.ctx, x.tx, db.F("select ? from supplements where user_id = ? order by sort_order asc",
		db.Supplements.Columns("supplements"), x.userID))
	if err != nil {
		return err
	}
	list := make([]*js.Object, len(stored))
	for i, row := range stored {
		parsed, err := js.Parse(js.Stringify(row))
		if err != nil {
			return err
		}
		object, ok := parsed.(*js.Object)
		if !ok {
			return errors.New("a supplement is not an object")
		}
		object.Delete("userId")
		if rule, ok := schedule.Resolved(supplements.ScheduleOf(row)); ok {
			object.Set("scheduleRule", rule)
		} else {
			object.Set("scheduleRule", nil)
		}
		list[i] = object
	}
	names := namesByID(list)
	if err := x.json.rows("supplements", list); err != nil {
		return err
	}
	err = x.csv("supplements.csv",
		[]string{"name", "schedule_type", "schedule_days", "schedule_start_date", "schedule_rule", "time_of_day", "reminder_times", "is_active"},
		rowsOf(list, func(row *js.Object) []any {
			return []any{row.Get("name"), row.Get("scheduleType"), joined(row.Get("scheduleDays")), row.Get("scheduleStartDate"),
				row.Get("scheduleRule"), row.Get("timeOfDay"), joined(row.Get("reminderTimes")), row.Get("isActive")}
		}))
	if err != nil {
		return err
	}

	ingredients, err := x.query(db.F(`select supplement_ingredients.id as "id", supplement_ingredients.supplement_id as "supplementId",
		supplement_ingredients.food_id as "foodId", foods.name as "foodName", supplement_ingredients.servings as "servings",
		supplement_ingredients.sort_order as "sortOrder"
		from supplement_ingredients
		inner join supplements on supplements.id = supplement_ingredients.supplement_id
		inner join foods on foods.id = supplement_ingredients.food_id
		where supplements.user_id = ? order by supplement_ingredients.supplement_id asc, supplement_ingredients.sort_order asc`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("supplementIngredients", ingredients); err != nil {
		return err
	}
	return x.csv("supplement-ingredients.csv", []string{"supplement", "food", "servings"},
		rowsOf(ingredients, func(row *js.Object) []any {
			return []any{names[text(row.Get("supplementId"))], row.Get("foodName"), row.Get("servings")}
		}))
}

// days writes what belongs to single days and moments.
func (x *exporter) days() error {
	weight, err := x.table("weightEntries", db.WeightEntries, "entry_date asc")
	if err != nil {
		return err
	}
	if err := x.csv("weight.csv", []string{"date", "weight_kg", "logged_at", "notes"},
		rowsOf(weight, fields("entryDate", "weightKg", "loggedAt", "notes"))); err != nil {
		return err
	}

	sleep, err := x.table("sleepEntries", db.SleepEntries, "entry_date asc")
	if err != nil {
		return err
	}
	if err := x.csv("sleep.csv",
		[]string{"date", "duration_minutes", "quality", "bedtime", "wake_time", "wake_ups", "sleep_latency_minutes", "deep_sleep_minutes", "light_sleep_minutes", "rem_sleep_minutes", "source", "notes"},
		rowsOf(sleep, fields("entryDate", "durationMinutes", "quality", "bedtime", "wakeTime", "wakeUps", "sleepLatencyMinutes", "deepSleepMinutes", "lightSleepMinutes", "remSleepMinutes", "source", "notes"))); err != nil {
		return err
	}

	properties, err := x.table("dayProperties", db.DayProperties, "date asc")
	if err != nil {
		return err
	}
	if err := x.csv("day-properties.csv", []string{"date", "is_fasting_day", "notes", "water_ml", "activity_calories", "activity_note"},
		rowsOf(properties, fields("date", "isFastingDay", "notes", "waterMl", "activityCalories", "activityNote"))); err != nil {
		return err
	}

	fasting, err := x.table("fastingSessions", db.FastingSessions, "started_at asc")
	if err != nil {
		return err
	}
	return x.csv("fasting-sessions.csv", []string{"id", "started_at", "ended_at", "target_hours"},
		rowsOf(fasting, fields("id", "startedAt", "endedAt", "targetHours")))
}

var trainingSetCSVHeaders = []string{"workout_id", "date", "started_at", "ended_at", "workout", "activity", "distance_m",
	"workout_effort", "net_kcal", "workout_notes", "exercise", "set", "kind", "status", "weight_kg", "reps", "seconds",
	"seconds_right", "meters", "reps_left", "done_at", "pain", "pain_note", "notes"}

// trainingSetCSVRows is one row per set; a workout without exercises (cardio) is one
// row of its own.
func trainingSetCSVRows(session *js.Object) [][]any {
	object := func(value any) *js.Object {
		o, _ := value.(*js.Object)
		return o
	}
	doc := object(session.Get("doc"))
	workout := []any{session.Get("id"), session.Get("date"), session.Get("startedAt"), session.Get("endedAt"),
		doc.Get("name"), doc.Get("activity"), doc.Get("distanceM"), doc.Get("workoutEffort"), session.Get("netKcal"), doc.Get("notes")}
	var rows [][]any
	items, _ := doc.Get("items").([]any)
	for _, entry := range items {
		item := object(entry)
		pain := object(item.Get("pain"))
		sets, _ := item.Get("sets").([]any)
		for i, entry := range sets {
			set := object(entry)
			actual := object(set.Get("actual"))
			rows = append(rows, slices.Concat(workout, []any{item.Get("name"), float64(i + 1), set.Get("kind"), set.Get("status")},
				fields("kg", "reps", "seconds", "secondsRight", "meters")(actual),
				[]any{set.Get("effort"), set.Get("doneAt"), pain.Get("score"), pain.Get("note"), item.Get("note")}))
		}
	}
	if len(rows) == 0 {
		rows = [][]any{slices.Concat(workout, make([]any, len(trainingSetCSVHeaders)-len(workout)))}
	}
	return rows
}

func (x *exporter) training() error {
	ids, err := x.ids(db.F("select id from training_sessions where user_id = ? order by started_at asc, id asc", x.userID))
	if err != nil {
		return err
	}
	file, err := x.open("csv/training-sets.csv")
	if err != nil {
		return err
	}
	if _, err := file.WriteString(toCSV(trainingSetCSVHeaders, nil)); err != nil {
		return err
	}
	lines := csvPage{file: file}
	// A workout can be 128 KB.
	err = x.json.pages("trainingSessions", ids, 20, func(part []string) ([]*js.Object, error) {
		return x.query(db.F("select ? from training_sessions where user_id = ? and ?",
			db.TrainingSessions.ByKey("userId"), x.userID, db.In(db.Raw("id"), part)))
	}, func(rows []*js.Object) {
		for _, session := range rows {
			lines.add(trainingSetCSVRows(session))
		}
	}, lines.write)
	if err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	for _, list := range []struct {
		field string
		table *db.Table
		order string
	}{
		{"trainingPlans", db.TrainingPlans, "name asc"},
		{"trainingGoals", db.TrainingGoals, "start_date asc"},
		{"trainingExercises", db.TrainingExercises, "name asc"},
		{"trainingMeasurements", db.TrainingMeasurements, "date asc"},
	} {
		if _, err := x.table(list.field, list.table, list.order); err != nil {
			return err
		}
	}
	return nil
}

func (x *exporter) planning() error {
	planned, err := x.query(db.F(`select ?, COALESCE(planned_meals.quick_name, foods.name, recipes.name) as "name"
		from planned_meals
		left join foods on planned_meals.food_id = foods.id and foods.user_id = ?
		left join recipes on planned_meals.recipe_id = recipes.id and recipes.user_id = ?
		where planned_meals.user_id = ? order by planned_meals.date asc, planned_meals.created_at asc`,
		db.PlannedMeals.ByKey("userId"), x.userID, x.userID, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("plannedMeals", planned); err != nil {
		return err
	}
	if err := x.csv("meal-plan.csv", []string{"date", "meal", "name", "servings", "people", "cooked_servings"},
		rowsOf(planned, fields("date", "mealType", "name", "servings", "people", "cookedServings"))); err != nil {
		return err
	}

	items, err := x.table("shoppingItems", db.ShoppingItems, "created_at asc")
	if err != nil {
		return err
	}
	if err := x.csv("shopping-list.csv", []string{"name", "amount", "unit", "count", "category", "checked"},
		rowsOf(items, fields("name", "amount", "unit", "count", "category", "checked"))); err != nil {
		return err
	}
	_, err = x.table("shoppingPrefs", db.ShoppingPrefs, "key asc")
	return err
}

// settings writes reminders, workouts, reviews, goals, preferences and meal types.
func (x *exporter) settings() error {
	reminders, err := x.table("reminders", db.Reminders, "time asc")
	if err != nil {
		return err
	}
	if err := x.csv("reminders.csv", []string{"kind", "meal_type", "time", "weekdays", "enabled"},
		rowsOf(reminders, func(row *js.Object) []any {
			return []any{row.Get("kind"), row.Get("mealType"), row.Get("time"), joined(row.Get("weekdays")), row.Get("enabled")}
		})); err != nil {
		return err
	}
	if err := x.training(); err != nil {
		return err
	}
	if _, err := x.table("yearRecaps", db.YearRecaps, "year asc"); err != nil {
		return err
	}

	goals, err := x.all(db.UserGoals, "")
	if err != nil {
		return err
	}
	if err := x.json.field("goals", first(goals)); err != nil {
		return err
	}
	if len(goals) > 0 {
		if err := x.csv("goals.csv",
			[]string{"calorie_goal", "protein_goal", "carb_goal", "fat_goal", "fiber_goal", "sodium_goal", "sugar_goal", "target_weight", "target_date"},
			rowsOf(goals[:1], fields("calorieGoal", "proteinGoal", "carbGoal", "fatGoal", "fiberGoal", "sodiumGoal", "sugarGoal", "targetWeightKg", "targetDate"))); err != nil {
			return err
		}
	}

	preferences, err := x.all(db.UserPreferences, "")
	if err != nil {
		return err
	}
	if err := x.json.field("preferences", first(preferences)); err != nil {
		return err
	}

	mealTypes, err := x.table("customMealTypes", db.CustomMealTypes, "sort_order asc")
	if err != nil {
		return err
	}
	if err := x.csv("meal-types.csv", []string{"name", "sort_order"}, rowsOf(mealTypes, fields("name", "sortOrder"))); err != nil {
		return err
	}
	_, err = x.table("favoriteMealTimeframes", db.FavoriteMealTimeframes, "sort_order asc")
	return err
}

// assistant writes the AI tasks and the assistant chat.
func (x *exporter) assistant() error {
	taskIDs, err := x.ids(db.F("select id from ai_tasks where user_id = ? order by created_at asc, id asc", x.userID))
	if err != nil {
		return err
	}
	err = x.json.pages("aiTasks", taskIDs, 100, func(part []string) ([]*js.Object, error) {
		return x.query(db.F("select ? from ai_tasks where user_id = ? and ?",
			db.AITasks.ByKey("userId"), x.userID, db.In(db.Raw("ai_tasks.id"), part)))
	}, func(rows []*js.Object) {
		for _, task := range rows {
			x.images.addList(task.Get("photoUrls"))
		}
	}, nothing)
	if err != nil {
		return err
	}

	messages, err := x.query(db.F(`select id as "id", task_id as "taskId", role as "role", text as "text", outcome as "outcome",
		read_at as "readAt", created_at as "createdAt" from claude_task_messages where user_id = ? order by created_at asc`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("aiTaskMessages", messages); err != nil {
		return err
	}
	conversations, err := x.query(db.F(`select id as "id", title as "title", created_at as "createdAt",
		last_message_at as "lastMessageAt" from chat_conversations where user_id = ? order by created_at asc`, x.userID))
	if err != nil {
		return err
	}
	if err := x.json.rows("chatConversations", conversations); err != nil {
		return err
	}

	messageIDs, err := x.ids(db.F("select id from chat_messages where user_id = ? order by created_at asc, id asc", x.userID))
	if err != nil {
		return err
	}
	// An answer can hold a megabyte of what the tools returned.
	err = x.json.pages("chatMessages", messageIDs, 10, func(part []string) ([]*js.Object, error) {
		return x.query(db.F(`select chat_messages.id as "id", chat_messages.conversation_id as "conversationId",
			chat_messages.role as "role", chat_messages.status as "status", chat_messages.reason as "reason",
			chat_messages.parts as "parts", chat_messages.image_urls as "imageUrls", chat_messages.created_at as "createdAt"
			from chat_messages where user_id = ? and ?`, x.userID, db.In(db.Raw("chat_messages.id"), part)))
	}, func(rows []*js.Object) {
		for _, message := range rows {
			x.images.addList(message.Get("imageUrls"))
		}
	}, nothing)
	if err != nil {
		return err
	}

	queued, err := x.query(db.F(`select id as "id", conversation_id as "conversationId", text as "text", image_urls as "imageUrls",
		hold_reason as "holdReason", created_at as "createdAt" from chat_queued_messages where user_id = ? order by created_at asc, id asc`, x.userID))
	if err != nil {
		return err
	}
	for _, message := range queued {
		x.images.addList(message.Get("imageUrls"))
	}
	return x.json.rows("chatQueuedMessages", queued)
}

// BuildExport is buildAccountExport.
func BuildExport(ctx context.Context, userID string) (*zipfile.Archive, error) {
	return ownership.RunExclusive(func() (*zipfile.Archive, error) {
		return zipfile.Build(func(add zipfile.Add) error {
			x := &exporter{ctx: ctx, userID: userID, add: add, images: imageSet{seen: map[string]bool{}}}
			if err := x.file("README.txt", readme); err != nil {
				return err
			}
			err := app.DB().Tx(ctx, func(tx *db.Tx) error {
				if _, err := db.Exec(ctx, tx, db.Raw("set transaction isolation level repeatable read read only")); err != nil {
					return err
				}
				x.tx = tx
				return x.write()
			})
			if err != nil {
				return err
			}
			for _, name := range x.images.names {
				content, err := os.ReadFile(filepath.Join(images.UploadDir(), name))
				if err != nil {
					// A missing file must not fail the whole export.
					report.Error(ctx, err, report.Extra("name", name))
					continue
				}
				// Uploaded images are compressed already.
				entry, err := add("images/"+name, true)
				if err != nil {
					return err
				}
				if _, err := entry.Write(content); err != nil {
					return err
				}
				if err := entry.Close(); err != nil {
					return err
				}
			}
			return nil
		})
	})
}
