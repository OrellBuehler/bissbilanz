package actions

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/schedule"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// MaxPreviewDetails is MAX_PREVIEW_DETAILS. A card holds the whole call: values
// are never shortened, and a call that needs more lines is sent back to the model
// to split.
const MaxPreviewDetails = 200

// Preview is a ChatActionPreview.
type Preview struct {
	Summary string   `json:"summary"`
	Details []string `json:"details"`
}

// PreviewContext is PreviewContext.
type PreviewContext struct {
	UserID string
	Locale string
	Today  func(ctx context.Context) (string, error)
}

// PreviewResult is either Error, which goes back to the model without asking the
// user, or Preview with the input that runs once the user approves.
type PreviewResult struct {
	Error   string
	Preview *Preview
	Input   *js.Object
}

var (
	uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

const dash = "—"

type builder func(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error)

func refused(message string) (PreviewResult, error) { return PreviewResult{Error: message}, nil }

func notFound(what string) (PreviewResult, error) { return refused(what + " not found") }

func shown(input *js.Object, summary string, details ...string) (PreviewResult, error) {
	if details == nil {
		details = []string{}
	}
	return PreviewResult{Input: input, Preview: &Preview{Summary: summary, Details: details}}, nil
}

// parsed validates the input of a builder with a strict schema, the ones in
// PREVIEW_SCHEMAS: a field the card does not show is rejected.
func parsed(build func(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error), name string) builder {
	return func(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
		data, invalid := zod.ParseInto[*js.Object]("chat:"+name, input)
		if invalid != nil {
			issues := make([]string, len(invalid.Issues))
			for i, issue := range invalid.Issues {
				parts, _ := issue.Get("path").([]any)
				path := make([]string, len(parts))
				for j, part := range parts {
					path[j], _ = js.ToString(part)
				}
				where := strings.Join(path, ".")
				if where == "" {
					where = "input"
				}
				message, _ := issue.Get("message").(string)
				issues[i] = where + ": " + message
			}
			return refused("Invalid arguments: " + strings.Join(issues, "; "))
		}
		return build(ctx, data, c)
	}
}

func text(value any) string {
	s, _ := value.(string)
	return s
}

func number(value int) string { return strconv.Itoa(value) }

func msg(locale, key string, pairs ...string) string { return messages.Text(locale, key, pairs...) }

func quoted(name string) string { return "“" + name + "”" }

const entryName = `COALESCE("food_entries"."quick_name", "foods"."name", "recipes"."name", "supplements"."name", '')`

const entryJoins = ` from "food_entries"` +
	` left join "foods" on "foods"."id" = "food_entries"."food_id"` +
	` left join "recipes" on "recipes"."id" = "food_entries"."recipe_id"` +
	` left join "supplements" on "supplements"."id" = "food_entries"."supplement_id"`

func countRows(ctx context.Context, from string, where ...db.Frag) (int, error) {
	n, err := db.One[int](ctx, app.DB(), db.F("select count(*) from "+from+" ?", db.Where(where...)))
	if err != nil || n == nil {
		return 0, err
	}
	return *n, nil
}

func collectIDs(value any, into []string) []string {
	switch x := value.(type) {
	case string:
		if uuidPattern.MatchString(x) && !slices.Contains(into, x) {
			into = append(into, x)
		}
	case []any:
		for _, item := range x {
			into = collectIDs(item, into)
		}
	case *js.Object:
		for _, key := range x.Keys() {
			into = collectIDs(x.Get(key), into)
		}
	}
	return into
}

type named struct {
	ID   string `db:"id"`
	Name string `db:"name"`
}

// namesOf are the names of the user's foods, recipes, supplements and entries
// the input refers to.
func namesOf(ctx context.Context, userID string, input any) (map[string]string, error) {
	ids := collectIDs(input, nil)
	names := map[string]string{}
	if len(ids) == 0 {
		return names, nil
	}
	statements := []db.Frag{}
	for _, table := range []string{"foods", "recipes", "supplements"} {
		statements = append(statements, db.F("select id, name from "+table+" ?",
			db.Where(db.F("user_id = ?", userID), db.In(db.Raw("id"), ids))))
	}
	statements = append(statements, db.F(`select "food_entries"."id", `+entryName+` as name`+entryJoins+" ?",
		db.Where(db.F(`"food_entries"."user_id" = ?`, userID), db.In(db.Raw(`"food_entries"."id"`), ids))))
	for _, statement := range statements {
		rows, err := db.All[named](ctx, app.DB(), statement)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			names[row.ID] = row.Name
		}
	}
	return names, nil
}

// describeValue is a readable form of any input value: ids become names,
// objects their fields.
func describeValue(value any, names map[string]string, locale string) string {
	switch x := value.(type) {
	case nil, js.Undefined:
		return dash
	case string:
		if name, ok := names[x]; ok {
			return quoted(name)
		}
		return x
	case float64:
		return FormatNumber(x, locale, 6)
	case bool:
		return strconv.FormatBool(x)
	case []any:
		if len(x) == 0 {
			return dash
		}
		items := make([]string, len(x))
		for i, item := range x {
			items[i] = describeValue(item, names, locale)
		}
		return strings.Join(items, ", ")
	}
	object, _ := value.(*js.Object)
	fields := []string{}
	for _, key := range object.Keys() {
		field := object.Get(key)
		if js.IsUndefined(field) {
			continue
		}
		if strings.HasSuffix(key, "Id") || key == "id" {
			fields = append(fields, describeValue(field, names, locale))
		} else {
			fields = append(fields, key+" "+describeValue(field, names, locale))
		}
	}
	return strings.Join(fields, " ")
}

func isRecord(value any) bool {
	o, ok := value.(*js.Object)
	return ok && o != nil
}

// lineOf is the line of a list item at a place counted from 1; false when the
// item has another shape.
type lineOf func(item *js.Object, index string) (string, bool)

// itemLines is one line per list item.
func itemLines(items []any, line lineOf, names map[string]string, locale string) []string {
	out := make([]string, len(items))
	for i, item := range items {
		index := number(i + 1)
		if o, ok := item.(*js.Object); ok && line != nil {
			if own, ok := line(o, index); ok {
				out[i] = own
				continue
			}
		}
		out[i] = msg(locale, "chat_action_list_item", "index", index, "value", describeValue(item, names, locale))
	}
	return out
}

// fieldLine is the lines for one field the call sets, with the current value
// where there is one; a list of records gets a heading and one line per item.
func fieldLine(key string, value any, current *js.Object, names map[string]string, locale string) []string {
	before := current.Get(key)
	if isCleared(value) && holdsValue(before) {
		return []string{msg(locale, "chat_action_field_cleared_was", "field", key, "value", describeValue(before, names, locale))}
	}
	list, isList := value.([]any)
	if isList && len(list) == 0 {
		return []string{msg(locale, "chat_action_field_cleared", "field", key)}
	}
	if slices.ContainsFunc(list, isRecord) {
		return append([]string{msg(locale, "chat_action_list_set", "field", key, "count", number(len(list)))},
			itemLines(list, nil, names, locale)...)
	}
	now := describeValue(value, names, locale)
	if !holdsValue(before) || isList || isRecord(value) {
		return []string{msg(locale, "chat_action_field_set", "field", key, "value", now)}
	}
	return []string{msg(locale, "chat_action_field_changed", "field", key, "from", describeValue(before, names, locale), "to", now)}
}

// fieldLines is every field the call sets, in the order of the input, without
// skip and with the lines claimed for a field instead of its own.
func fieldLines(input *js.Object, skip string, claimed map[string][]string, current *js.Object, names map[string]string, locale string) []string {
	lines := []string{}
	for _, key := range input.Keys() {
		value := input.Get(key)
		if key == skip || js.IsUndefined(value) {
			continue
		}
		if own, ok := claimed[key]; ok {
			lines = append(lines, own...)
		} else {
			lines = append(lines, fieldLine(key, value, current, names, locale)...)
		}
	}
	return lines
}

// photoLine says what happens to the current photo; a replaced or removed one is
// deleted.
func photoLine(current, next any, locale string) string {
	switch {
	case current == next:
		return msg(locale, "chat_action_photo_unchanged")
	case js.IsNullish(current):
		return msg(locale, "chat_action_photo_added")
	case next == nil:
		return msg(locale, "chat_action_photo_removed")
	}
	return msg(locale, "chat_action_photo_replaced")
}

func deleteEntry(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id := text(input.Get("entryId"))
	entry, err := db.One[struct {
		Name     string   `db:"name"`
		Date     string   `db:"date"`
		MealType string   `db:"meal_type"`
		Servings float64  `db:"servings"`
		Calories *float64 `db:"calories"`
	}](ctx, app.DB(), db.F(`select `+entryName+` as name, "food_entries"."date", "food_entries"."meal_type", "food_entries"."servings", `+
		`COALESCE("food_entries"."quick_calories", "foods"."calories") * "food_entries"."servings" as calories`+entryJoins+
		` where ("food_entries"."id" = ? and "food_entries"."user_id" = ?)`, id, c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if entry == nil {
		return notFound("Entry")
	}
	details := []string{}
	if entry.Calories != nil {
		details = append(details, msg(c.Locale, "chat_action_entry_detail",
			"servings", FormatNumber(entry.Servings, c.Locale, 2), "calories", FormatNumber(*entry.Calories, c.Locale, 0)))
	}
	return shown(js.NewObject("entryId", id, "date", entry.Date),
		msg(c.Locale, "chat_action_delete_entry", "name", entry.Name, "meal", entry.MealType, "date", FormatDate(entry.Date, c.Locale)),
		details...)
}

func copyEntries(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	from := text(input.Get("fromDate"))
	to, ok := input.Get("toDate").(string)
	if !ok {
		var err error
		if to, err = c.Today(ctx); err != nil {
			return PreviewResult{}, err
		}
	}
	rows, err := db.All[struct {
		Name     string `db:"name"`
		MealType string `db:"meal_type"`
	}](ctx, app.DB(), db.F(`select `+entryName+` as name, "food_entries"."meal_type"`+entryJoins+
		` where ("food_entries"."user_id" = ? and "food_entries"."date" = ?) order by "food_entries"."eaten_at" asc`, c.UserID, from))
	if err != nil {
		return PreviewResult{}, err
	}
	if len(rows) == 0 {
		return refused("There are no entries on " + from + " to copy")
	}
	details := make([]string, len(rows))
	for i, row := range rows {
		details[i] = row.Name + " (" + row.MealType + ")"
	}
	return shown(js.NewObject("fromDate", from, "toDate", to),
		msg(c.Locale, "chat_action_copy_entries", "count", number(len(rows)), "from", FormatDate(from, c.Locale), "to", FormatDate(to, c.Locale)),
		details...)
}

// forcedEntries is how many diary entries go with a forced delete.
func forcedEntries(ctx context.Context, input *js.Object, userID, column, id string) (int, error) {
	if input.Get("force") != true {
		return 0, nil
	}
	return countRows(ctx, "food_entries", db.F("user_id = ?", userID), db.F(column+" = ?", id))
}

func deleteFood(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id := text(input.Get("foodId"))
	food, err := db.One[struct {
		Name  string  `db:"name"`
		Brand *string `db:"brand"`
	}](ctx, app.DB(), db.F("select name, brand from foods where (id = ? and user_id = ?)", id, c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if food == nil {
		return notFound("Food")
	}
	entries, err := forcedEntries(ctx, input, c.UserID, "food_id", id)
	if err != nil {
		return PreviewResult{}, err
	}
	summary := msg(c.Locale, "chat_action_delete_food", "name", food.Name)
	if entries > 0 {
		summary = msg(c.Locale, "chat_action_delete_food_with_entries", "name", food.Name, "count", number(entries))
	}
	details := []string{}
	if food.Brand != nil && *food.Brand != "" {
		details = append(details, *food.Brand)
	}
	return shown(input, summary, details...)
}

// nameOf is the name of a row of the user, nil without one.
func nameOf(ctx context.Context, table, userID, id string) (*string, error) {
	return db.One[string](ctx, app.DB(), db.F("select name from "+table+" where (id = ? and user_id = ?)", id, userID))
}

func deleteRecipe(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id := text(input.Get("recipeId"))
	name, err := nameOf(ctx, "recipes", c.UserID, id)
	if err != nil {
		return PreviewResult{}, err
	}
	if name == nil {
		return notFound("Recipe")
	}
	entries, err := forcedEntries(ctx, input, c.UserID, "recipe_id", id)
	if err != nil {
		return PreviewResult{}, err
	}
	summary := msg(c.Locale, "chat_action_delete_recipe", "name", *name)
	if entries > 0 {
		summary = msg(c.Locale, "chat_action_delete_recipe_with_entries", "name", *name, "count", number(entries))
	}
	return shown(input, summary)
}

func mergeFoods(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	keeper := text(input.Get("keeperId"))
	sourceIDs := []string{}
	list, _ := input.Get("sourceIds").([]any)
	for _, v := range list {
		sourceIDs = append(sourceIDs, text(v))
	}
	ids := []string{keeper}
	for _, id := range sourceIDs {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	rows, err := db.All[named](ctx, app.DB(), db.F("select id, name from foods ?",
		db.Where(db.F("user_id = ?", c.UserID), db.In(db.Raw("id"), ids))))
	if err != nil {
		return PreviewResult{}, err
	}
	names := map[string]string{}
	for _, row := range rows {
		names[row.ID] = row.Name
	}
	for _, id := range ids {
		if _, ok := names[id]; !ok {
			return notFound("Food")
		}
	}
	details := []string{}
	overrides, _ := input.Get("overrides").(*js.Object)
	for _, field := range overrides.Keys() {
		details = append(details, msg(c.Locale, "chat_action_merge_foods_override",
			"field", field, "value", describeValue(overrides.Get(field), names, c.Locale)))
	}
	sources := 0
	for _, id := range sourceIDs {
		if id != keeper {
			sources++
			details = append(details, msg(c.Locale, "chat_action_merge_foods_detail", "name", names[id]))
		}
	}
	return shown(input, msg(c.Locale, "chat_action_merge_foods", "count", number(sources+1), "name", names[keeper]), details...)
}

func deleteSupplement(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	name, err := nameOf(ctx, "supplements", c.UserID, text(input.Get("supplementId")))
	if err != nil {
		return PreviewResult{}, err
	}
	if name == nil {
		return notFound("Supplement")
	}
	return shown(input, msg(c.Locale, "chat_action_delete_supplement", "name", *name))
}

func unlogSupplement(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id := text(input.Get("supplementId"))
	name, err := nameOf(ctx, "supplements", c.UserID, id)
	if err != nil {
		return PreviewResult{}, err
	}
	if name == nil {
		return notFound("Supplement")
	}
	date, ok := input.Get("date").(string)
	if !ok {
		if date, err = c.Today(ctx); err != nil {
			return PreviewResult{}, err
		}
	}
	return shown(js.NewObject("supplementId", id, "date", date),
		msg(c.Locale, "chat_action_unlog_supplement", "name", *name, "date", FormatDate(date, c.Locale)))
}

func deleteWeight(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	row, err := db.One[struct {
		WeightKg float64 `db:"weight_kg"`
		Date     string  `db:"entry_date"`
	}](ctx, app.DB(), db.F("select weight_kg, entry_date from weight_entries where (id = ? and user_id = ?)",
		text(input.Get("weightId")), c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if row == nil {
		return notFound("Weight entry")
	}
	return shown(input, msg(c.Locale, "chat_action_delete_weight",
		"date", FormatDate(row.Date, c.Locale), "weight", FormatNumber(row.WeightKg, c.Locale, 1)))
}

func deleteSleep(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	row, err := db.One[struct {
		Date    string `db:"entry_date"`
		Minutes int    `db:"duration_minutes"`
	}](ctx, app.DB(), db.F("select entry_date, duration_minutes from sleep_entries where (id = ? and user_id = ?)",
		text(input.Get("id")), c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if row == nil {
		return notFound("Sleep entry")
	}
	hours, minutes := hoursMinutes(float64(row.Minutes))
	return shown(input, msg(c.Locale, "chat_action_delete_sleep", "date", FormatDate(row.Date, c.Locale)),
		msg(c.Locale, "chat_action_sleep_detail", "hours", hours, "minutes", minutes))
}

// hoursMinutes is Math.floor(m / 60) and m % 60 as texts.
func hoursMinutes(minutes float64) (string, string) {
	m := int(minutes)
	hours := m / 60
	if m%60 < 0 {
		hours--
	}
	return number(hours), number(m % 60)
}

func deleteDayProperties(_ context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	return shown(input, msg(c.Locale, "chat_action_delete_day_properties", "date", FormatDate(text(input.Get("date")), c.Locale)))
}

func deleteFast(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	row, err := db.One[struct {
		StartedAt   time.Time `db:"started_at"`
		EndedAt     time.Time `db:"ended_at"`
		TargetHours int       `db:"target_hours"`
		TimeZone    *string   `db:"time_zone"`
	}](ctx, app.DB(), db.F(`select "fasting_sessions"."started_at", "fasting_sessions"."ended_at", "fasting_sessions"."target_hours", "user_preferences"."time_zone"`+
		` from "fasting_sessions" left join "user_preferences" on "user_preferences"."user_id" = "fasting_sessions"."user_id"`+
		` where ("fasting_sessions"."id" = ? and "fasting_sessions"."user_id" = ?)`, text(input.Get("fastId")), c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if row == nil {
		return notFound("Fast")
	}
	zone := "UTC"
	if row.TimeZone != nil {
		zone = *row.TimeZone
	}
	start, err := FormatDateTime(row.StartedAt, c.Locale, zone)
	if err != nil {
		return PreviewResult{}, err
	}
	hours, minutes := hoursMinutes(js.Round((js.Millis(row.EndedAt) - js.Millis(row.StartedAt)) / 60000))
	return shown(input, msg(c.Locale, "chat_action_delete_fast", "start", start),
		msg(c.Locale, "chat_action_fast_detail", "hours", hours, "minutes", minutes, "target", number(row.TargetHours)))
}

func deleteReminder(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	row, err := db.One[db.RemindersRow](ctx, app.DB(), db.F("select ? from reminders where (id = ? and user_id = ?)",
		db.Reminders.Columns(""), text(input.Get("reminderId")), c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	if row == nil {
		return notFound("Reminder")
	}
	days := slices.Clone(row.Weekdays)
	slices.Sort(days)
	days = slices.Compact(days)
	meal := ""
	if row.MealType != nil {
		meal = *row.MealType
	}
	when := msg(c.Locale, "chat_action_reminder_every_day")
	if len(days) != 7 {
		names := make([]string, len(days))
		for i, day := range days {
			names[i] = FormatWeekday(day, c.Locale)
		}
		when = strings.Join(names, ", ")
	}
	return shown(input, msg(c.Locale, "chat_action_delete_"+row.Kind+"_reminder", "time", row.Time, "meal", meal), when)
}

func deleteMealType(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id := text(input.Get("mealTypeId"))
	name, err := nameOf(ctx, "custom_meal_types", c.UserID, id)
	if err != nil {
		return PreviewResult{}, err
	}
	if name == nil {
		return notFound("Meal type")
	}
	mine := db.F("user_id = ?", c.UserID)
	windows, err := countRows(ctx, "favorite_meal_timeframes", mine, db.F("custom_meal_type_id = ?", id))
	if err != nil {
		return PreviewResult{}, err
	}
	entries, err := countRows(ctx, "food_entries", mine, db.F("meal_type = ?", *name))
	if err != nil {
		return PreviewResult{}, err
	}
	reminders, err := countRows(ctx, "reminders", mine, db.F("kind = ?", "meal"), db.F("meal_type = ?", *name))
	if err != nil {
		return PreviewResult{}, err
	}
	if windows > 0 {
		return refused("Meal type is used in favorites meal timeframes and cannot be deleted. Change favoriteMealTimeframes with update_preferences first.")
	}
	details := []string{}
	if entries > 0 {
		details = append(details, msg(c.Locale, "chat_action_meal_type_entries", "count", number(entries), "name", *name))
	}
	if reminders > 0 {
		details = append(details, msg(c.Locale, "chat_action_meal_type_reminders", "count", number(reminders), "name", *name))
	}
	return shown(input, msg(c.Locale, "chat_action_delete_meal_type", "name", *name), details...)
}

func hhmm(minute int) string { return pad(minute/60) + ":" + pad(minute%60) }

func windowLine(locale string) lineOf {
	return func(item *js.Object, index string) (string, bool) {
		meal, ok1 := item.Get("mealType").(string)
		start, ok2 := item.Get("startTime").(string)
		end, ok3 := item.Get("endTime").(string)
		if !ok1 || !ok2 || !ok3 {
			return "", false
		}
		return msg(locale, "chat_action_list_item", "index", index, "value", meal+" "+start+"–"+end), true
	}
}

type window struct {
	MealType    string `db:"meal_type"`
	StartMinute int    `db:"start_minute"`
	EndMinute   int    `db:"end_minute"`
}

// timeframeLines is a replacement of the favourite time windows: every new window
// and every current one.
func timeframeLines(value any, current []window, locale string) []string {
	list, ok := value.([]any)
	if !ok {
		return fieldLine("favoriteMealTimeframes", value, nil, nil, locale)
	}
	removed := []string{}
	if len(current) > 0 {
		items := make([]any, len(current))
		for i, w := range current {
			items[i] = js.NewObject("mealType", w.MealType, "startTime", hhmm(w.StartMinute), "endTime", hhmm(w.EndMinute))
		}
		removed = append([]string{msg(locale, "chat_action_timeframes_current")}, itemLines(items, windowLine(locale), nil, locale)...)
	}
	if len(list) == 0 {
		return append([]string{msg(locale, "chat_action_timeframes_cleared", "count", number(len(current)))}, removed...)
	}
	lines := []string{msg(locale, "chat_action_timeframes_replaced", "from", number(len(current)), "to", number(len(list)))}
	lines = append(lines, itemLines(list, windowLine(locale), nil, locale)...)
	return append(lines, removed...)
}

// preferenceListsOf reads the lists of a preferences row, defaults without one.
func preferenceListsOf(row *js.Object) PreferenceLists {
	lists := PreferenceLists{
		VisibleNutrients: slices.Clone(nutrients.AllKeys), PinnedInsights: []string{}, CustomNutrientReferences: []string{},
	}
	if row == nil {
		return lists
	}
	read := func(v any) []string {
		out := []string{}
		items, _ := v.([]any)
		for _, item := range items {
			out = append(out, text(item))
		}
		return out
	}
	lists.VisibleNutrients = read(row.Get("visibleNutrients"))
	lists.PinnedInsights = read(row.Get("pinnedInsights"))
	if custom, ok := row.Get("customNutrientReferences").(*js.Object); ok {
		lists.CustomNutrientReferences = append(lists.CustomNutrientReferences, custom.Keys()...)
	}
	return lists
}

// preferenceLine is one preference the call sets: a reset to the default, a list
// that drops items, any other field.
func preferenceLine(field string, value any, row *js.Object, locale string) []string {
	if field == "waterGoalMl" && value == nil {
		goal, _ := preferences.Default().Get("waterGoalMl").(float64)
		return []string{msg(locale, "chat_action_reset_default", "field", field, "value", FormatNumber(goal, locale, 0))}
	}
	lines := fieldLine(field, value, row, nil, locale)
	if !slices.Contains(preferenceListKeys, field) || value == nil {
		return lines
	}
	items, ok := replacedPreferenceItems(field, value)
	if !ok {
		return lines
	}
	if gone := removed(preferenceListsOf(row).of(field), items); len(gone) > 0 {
		lines = append(lines, msg(locale, "chat_action_list_removed", "field", field, "values", strings.Join(gone, ", ")))
	}
	return lines
}

// object is a database row as the object Drizzle returns, nil for no row.
func object[T any](row *T, err error) (*js.Object, error) {
	if err != nil || row == nil {
		return nil, err
	}
	value, err := js.Parse(js.Stringify(row))
	if err != nil {
		return nil, err
	}
	out, _ := value.(*js.Object)
	return out, nil
}

// updatePreferences shows every preference the call sets, as it is stored (meal
// names resolved, repeats dropped), what a replaced list removes, and the
// favourite time windows it replaces.
func updatePreferences(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	row, err := object(db.One[db.UserPreferencesRow](ctx, app.DB(), db.F(
		"select ? from user_preferences where user_id = ?", db.UserPreferences.Columns(""), c.UserID)))
	if err != nil {
		return PreviewResult{}, err
	}
	windows, err := db.All[window](ctx, app.DB(), db.F(
		"select meal_type, start_minute, end_minute from favorite_meal_timeframes where user_id = ? order by start_minute asc", c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	custom, err := db.All[mealtypes.MealType](ctx, app.DB(), db.F(
		"select ? from custom_meal_types where user_id = ?", db.CustomMealTypes.Columns(""), c.UserID))
	if err != nil {
		return PreviewResult{}, err
	}
	patch, message, err := mcp.ResolvePreferencePatch(input, custom)
	if err != nil {
		return PreviewResult{}, err
	}
	if message != "" {
		return refused(message)
	}
	details := []string{}
	for _, field := range patch.Keys() {
		value := patch.Get(field)
		switch {
		case js.IsUndefined(value):
		case field == "favoriteMealTimeframes":
			details = append(details, timeframeLines(value, windows, c.Locale)...)
		default:
			details = append(details, preferenceLine(field, value, row, c.Locale)...)
		}
	}
	return shown(patch, msg(c.Locale, "chat_action_update_preferences"), details...)
}

// updateMealType shows a meal type change; a rename also lists what moves with it
// (meal reminders, time windows, the place in the meal order) and the entries
// that keep the old name.
func updateMealType(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	id, ok := input.Get("mealTypeId").(string)
	if !ok || !uuidPattern.MatchString(id) {
		return refused("Invalid arguments: mealTypeId: Invalid UUID")
	}
	mealType, err := object(db.One[struct {
		Name      string `db:"name" json:"name"`
		SortOrder int    `db:"sort_order" json:"sortOrder"`
	}](ctx, app.DB(), db.F("select name, sort_order from custom_meal_types where (id = ? and user_id = ?)", id, c.UserID)))
	if err != nil {
		return PreviewResult{}, err
	}
	if mealType == nil {
		return notFound("Meal type")
	}
	old := text(mealType.Get("name"))
	lines := []string{}
	if sortOrder := input.Get("sortOrder"); !js.IsUndefined(sortOrder) {
		lines = fieldLine("sortOrder", sortOrder, mealType, nil, c.Locale)
	}
	name, renames := input.Get("name").(string)
	name = js.Trim(name)
	if renames && name != old {
		mine := db.F("user_id = ?", c.UserID)
		reminders, err := countRows(ctx, "reminders", mine, db.F("kind = ?", "meal"), db.F("meal_type = ?", old))
		if err != nil {
			return PreviewResult{}, err
		}
		windows, err := countRows(ctx, "favorite_meal_timeframes", mine, db.F("custom_meal_type_id = ?", id))
		if err != nil {
			return PreviewResult{}, err
		}
		ordered, err := countRows(ctx, "user_preferences", mine, db.F("? = ANY(meal_order)", old))
		if err != nil {
			return PreviewResult{}, err
		}
		entries, err := countRows(ctx, "food_entries", mine, db.F("meal_type = ?", old))
		if err != nil {
			return PreviewResult{}, err
		}
		lines = append([]string{msg(c.Locale, "chat_action_field_changed", "field", "name", "from", old, "to", name)}, lines...)
		if reminders > 0 {
			lines = append(lines, msg(c.Locale, "chat_action_rename_reminders", "count", number(reminders), "name", name))
		}
		if windows > 0 {
			lines = append(lines, msg(c.Locale, "chat_action_rename_windows", "count", number(windows), "name", name))
		}
		if ordered > 0 {
			lines = append(lines, msg(c.Locale, "chat_action_rename_order", "name", name, "from", old))
		}
		if entries > 0 {
			lines = append(lines, msg(c.Locale, "chat_action_meal_type_entries", "count", number(entries), "name", old))
		}
	}
	return shown(input, msg(c.Locale, "chat_action_update_meal_type", "name", old), lines...)
}

// claims are the lines of fields that need more than one (replaced lists item by
// item, the photo).
type claims func(input *js.Object, names map[string]string, locale string) map[string][]string

// recordUpdate shows a change to a food, recipe or supplement: every field of the
// call with its current value. load returns the row, nil without one.
func recordUpdate(key, summary, what string, load func(ctx context.Context, userID, id string) (*js.Object, claims, error)) builder {
	return func(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
		id, ok := input.Get(key).(string)
		if !ok || !uuidPattern.MatchString(id) {
			return refused("Invalid arguments: " + key + ": Invalid UUID")
		}
		row, claim, err := load(ctx, c.UserID, id)
		if err != nil {
			return PreviewResult{}, err
		}
		if row == nil {
			return notFound(what)
		}
		names, err := namesOf(ctx, c.UserID, input)
		if err != nil {
			return PreviewResult{}, err
		}
		var claimed map[string][]string
		if claim != nil {
			claimed = claim(input, names, c.Locale)
		}
		name, _ := js.ToString(row.Get("name"))
		return shown(input, msg(c.Locale, summary, "name", name), fieldLines(input, key, claimed, row, names, c.Locale)...)
	}
}

func loadRow[T any](ctx context.Context, table *db.Table, name, userID, id string) (*js.Object, error) {
	return object(db.One[T](ctx, app.DB(), db.F("select ? from "+name+" where (id = ? and user_id = ?)",
		table.Columns(""), id, userID)))
}

func photoLines(input, row *js.Object, locale string) map[string][]string {
	claimed := map[string][]string{}
	if next := input.Get("imageUrl"); !js.IsUndefined(next) {
		current := row.Get("imageUrl")
		if js.IsUndefined(current) {
			current = nil
		}
		claimed["imageUrl"] = []string{photoLine(current, next, locale)}
	}
	return claimed
}

func ingredientsHeading(from, to int, locale string) string {
	return msg(locale, "chat_action_ingredients_replaced", "from", number(from), "to", number(to))
}

var updateFood = recordUpdate("foodId", "chat_action_update_food", "Food",
	func(ctx context.Context, userID, id string) (*js.Object, claims, error) {
		row, err := loadRow[db.FoodsRow](ctx, db.Foods, "foods", userID, id)
		return row, func(input *js.Object, _ map[string]string, locale string) map[string][]string {
			return photoLines(input, row, locale)
		}, err
	})

func recipeIngredientLine(names map[string]string, locale string) lineOf {
	return func(item *js.Object, index string) (string, bool) {
		foodID, ok1 := item.Get("foodId").(string)
		quantity, ok2 := item.Get("quantity").(float64)
		if !ok1 || !ok2 {
			return "", false
		}
		return msg(locale, "chat_action_recipe_ingredient", "index", index,
			"quantity", FormatNumber(quantity, locale, 6),
			"unit", describeValue(item.Get("servingUnit"), names, locale),
			"name", describeValue(foodID, names, locale)), true
	}
}

func includedRecipeLine(names map[string]string, locale string) lineOf {
	return func(item *js.Object, index string) (string, bool) {
		recipeID, ok := item.Get("recipeId").(string)
		if !ok {
			return "", false
		}
		name := describeValue(recipeID, names, locale)
		if servings, ok := item.Get("servings").(float64); ok && js.IsUndefined(item.Get("grams")) {
			return msg(locale, "chat_action_include_servings", "index", index,
				"servings", FormatNumber(servings, locale, 6), "name", name), true
		}
		if grams, ok := item.Get("grams").(float64); ok && js.IsUndefined(item.Get("servings")) {
			return msg(locale, "chat_action_include_grams", "index", index,
				"grams", FormatNumber(grams, locale, 6), "name", name), true
		}
		return "", false
	}
}

func stepLine(locale string) lineOf {
	return func(item *js.Object, index string) (string, bool) {
		step, ok := item.Get("text").(string)
		if !ok {
			return "", false
		}
		key := "chat_action_step"
		if truthy(item.Get("imageUrl")) {
			key = "chat_action_step_with_photo"
		}
		return msg(locale, key, "index", index, "text", step), true
	}
}

// stepLines is a steps replacement: every new step, and what is deleted with the
// old ones. current holds the photo of each stored step, nil without one.
func stepLines(steps []any, current []*string, names map[string]string, locale string) []string {
	photos := []string{}
	for _, url := range current {
		if url != nil {
			photos = append(photos, *url)
		}
	}
	if len(steps) == 0 {
		return []string{msg(locale, "chat_action_steps_cleared", "count", number(len(current)), "photos", number(len(photos)))}
	}
	kept := map[string]bool{}
	for _, step := range steps {
		if url, ok := property(step, "imageUrl").(string); ok {
			kept[url] = true
		}
	}
	dropped := 0
	for _, url := range photos {
		if !kept[url] {
			dropped++
		}
	}
	lines := []string{msg(locale, "chat_action_steps_replaced", "from", number(len(current)), "to", number(len(steps)))}
	lines = append(lines, itemLines(steps, stepLine(locale), names, locale)...)
	if dropped > 0 {
		lines = append(lines, msg(locale, "chat_action_step_photos_deleted", "count", number(dropped)))
	}
	return lines
}

var updateRecipe = recordUpdate("recipeId", "chat_action_update_recipe", "Recipe",
	func(ctx context.Context, userID, id string) (*js.Object, claims, error) {
		row, err := loadRow[db.RecipesRow](ctx, db.Recipes, "recipes", userID, id)
		if err != nil || row == nil {
			return nil, nil, err
		}
		ingredients, err := countRows(ctx, "recipe_ingredients", db.F("recipe_id = ?", id))
		if err != nil {
			return nil, nil, err
		}
		photos, err := db.All[*string](ctx, app.DB(), db.F(
			"select image_url from recipe_steps where recipe_id = ? order by sort_order asc", id))
		if err != nil {
			return nil, nil, err
		}
		return row, func(input *js.Object, names map[string]string, locale string) map[string][]string {
			claimed := photoLines(input, row, locale)
			if list, _ := input.Get("ingredients").([]any); len(list) > 0 {
				claimed["ingredients"] = append([]string{ingredientsHeading(ingredients, len(list), locale)},
					itemLines(list, recipeIngredientLine(names, locale), names, locale)...)
			}
			if list, _ := input.Get("includeRecipes").([]any); len(list) > 0 {
				claimed["includeRecipes"] = append([]string{msg(locale, "chat_action_include_recipes", "count", number(len(list)))},
					itemLines(list, includedRecipeLine(names, locale), names, locale)...)
			}
			if list, ok := input.Get("steps").([]any); ok {
				claimed["steps"] = stepLines(list, photos, names, locale)
			}
			return claimed
		}, nil
	})

func supplementIngredientLine(names map[string]string, locale string) lineOf {
	return func(item *js.Object, index string) (string, bool) {
		servings := 1.0
		if n, ok := item.Get("servings").(float64); ok {
			servings = n
		}
		amount := FormatNumber(servings, locale, 6)
		food := item.Get("food")
		if id, ok := item.Get("foodId").(string); ok && js.IsUndefined(food) {
			return msg(locale, "chat_action_supplement_ingredient", "index", index,
				"servings", amount, "name", describeValue(id, names, locale)), true
		}
		if o, ok := food.(*js.Object); ok && js.IsUndefined(item.Get("foodId")) {
			if name, ok := o.Get("name").(string); ok {
				fields := o.Clone()
				fields.Delete("name")
				return msg(locale, "chat_action_supplement_new_food", "index", index, "servings", amount,
					"name", name, "fields", describeValue(fields, names, locale)), true
			}
		}
		return "", false
	}
}

var updateSupplement = recordUpdate("supplementId", "chat_action_update_supplement", "Supplement",
	func(ctx context.Context, userID, id string) (*js.Object, claims, error) {
		stored, err := db.One[db.SupplementsRow](ctx, app.DB(), db.F("select ? from supplements where (id = ? and user_id = ?)",
			db.Supplements.Columns(""), id, userID))
		if err != nil || stored == nil {
			return nil, nil, err
		}
		ingredients, err := countRows(ctx, "supplement_ingredients", db.F("supplement_id = ?", id))
		if err != nil {
			return nil, nil, err
		}
		due := schedule.Supplement{ScheduleRule: stored.ScheduleRule, ScheduleType: stored.ScheduleType}
		if stored.ScheduleDays != nil {
			due.ScheduleDays = *stored.ScheduleDays
		}
		row, err := object(stored, nil)
		if err != nil {
			return nil, nil, err
		}
		if rule, ok := schedule.Resolved(due); ok {
			row.Set("scheduleRule", rule)
		} else {
			row.Set("scheduleRule", nil)
		}
		return row, func(input *js.Object, names map[string]string, locale string) map[string][]string {
			list, _ := input.Get("ingredients").([]any)
			if len(list) == 0 {
				return nil
			}
			return map[string][]string{"ingredients": append([]string{ingredientsHeading(ingredients, len(list), locale)},
				itemLines(list, supplementIngredientLine(names, locale), names, locale)...)}
		}, nil
	})

// LoadDayDetails is loadDayDetails: the stored details of a date, or nil.
func LoadDayDetails(ctx context.Context, userID string, date any) (*js.Object, error) {
	day, ok := date.(string)
	if !ok || !dayPattern.MatchString(day) {
		return nil, nil
	}
	return object(db.One[db.DayPropertiesRow](ctx, app.DB(), db.F("select ? from day_properties where (user_id = ? and date = ?)",
		db.DayProperties.Columns(""), userID, day)))
}

// LoadAssistantLabels is loadAssistantLabels: the labels the assistant wrote on a
// food or recipe, which a set_*_labels call replaces.
func LoadAssistantLabels(ctx context.Context, userID, table string, id any) ([]string, error) {
	record, ok := id.(string)
	if !ok || !uuidPattern.MatchString(record) {
		return []string{}, nil
	}
	from, column := "food_labels", "food_id"
	if table != "foods" {
		from, column = "recipe_labels", "recipe_id"
	}
	return db.All[string](ctx, app.DB(), db.F("select label from "+from+" where ("+column+" = ? and user_id = ? and source = ?)",
		record, userID, "llm"))
}

// LoadPreferenceLists is loadPreferenceLists: the visible nutrients, pinned
// insights and custom reference keys as they are now.
func LoadPreferenceLists(ctx context.Context, userID string) (PreferenceLists, error) {
	row, err := object(db.One[struct {
		VisibleNutrients         []string `db:"visible_nutrients" json:"visibleNutrients"`
		PinnedInsights           []string `db:"pinned_insights" json:"pinnedInsights"`
		CustomNutrientReferences any      `db:"custom_nutrient_references" json:"customNutrientReferences"`
	}](ctx, app.DB(), db.F(
		"select visible_nutrients, pinned_insights, custom_nutrient_references from user_preferences where user_id = ?", userID)))
	if err != nil {
		return PreferenceLists{}, err
	}
	return preferenceListsOf(row), nil
}

// setDayProperties shows a change to a day's details: every field, a cleared one
// with what it held.
func setDayProperties(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
	date, ok := input.Get("date").(string)
	if !ok || !dayPattern.MatchString(date) {
		return refused("Invalid arguments: date: Invalid date")
	}
	current, err := LoadDayDetails(ctx, c.UserID, date)
	if err != nil {
		return PreviewResult{}, err
	}
	return shown(input, msg(c.Locale, "chat_action_set_day_properties", "date", FormatDate(date, c.Locale)),
		fieldLines(input, "date", nil, current, nil, c.Locale)...)
}

func setLabels(table, key, summary, what string) builder {
	return recordUpdate(key, summary, what, func(ctx context.Context, userID, id string) (*js.Object, claims, error) {
		name, err := nameOf(ctx, table, userID, id)
		if err != nil || name == nil {
			return nil, nil, err
		}
		stored, err := LoadAssistantLabels(ctx, userID, table, id)
		if err != nil {
			return nil, nil, err
		}
		labels := []any{}
		for _, label := range stored {
			labels = append(labels, label)
		}
		return js.NewObject("name", *name, "labels", labels), nil, nil
	})
}

// genericWrite shows any other write: the tool's label and every field of the call.
func genericWrite(name string) builder {
	return func(ctx context.Context, input *js.Object, c PreviewContext) (PreviewResult, error) {
		names, err := namesOf(ctx, c.UserID, input)
		if err != nil {
			return PreviewResult{}, err
		}
		return shown(input, msg(c.Locale, "chat_action_generic", "label", ToolLabel(name, c.Locale)),
			fieldLines(input, "", nil, nil, names, c.Locale)...)
	}
}

// previewBuilders have a strict schema: every input field is either shown on the
// card or rejected.
var previewBuilders = map[string]builder{
	"delete_entry":          parsed(deleteEntry, "delete_entry"),
	"copy_entries":          parsed(copyEntries, "copy_entries"),
	"delete_food":           parsed(deleteFood, "delete_food"),
	"merge_foods":           parsed(mergeFoods, "merge_foods"),
	"delete_recipe":         parsed(deleteRecipe, "delete_recipe"),
	"delete_supplement":     parsed(deleteSupplement, "delete_supplement"),
	"unlog_supplement":      parsed(unlogSupplement, "unlog_supplement"),
	"delete_weight":         parsed(deleteWeight, "delete_weight"),
	"delete_sleep":          parsed(deleteSleep, "delete_sleep"),
	"delete_day_properties": parsed(deleteDayProperties, "delete_day_properties"),
	"delete_fast":           parsed(deleteFast, "delete_fast"),
	"delete_reminder":       parsed(deleteReminder, "delete_reminder"),
	"delete_meal_type":      parsed(deleteMealType, "delete_meal_type"),
}

// fieldPreviewBuilders list every field the call sets.
var fieldPreviewBuilders = map[string]builder{
	"update_food":        updateFood,
	"update_recipe":      updateRecipe,
	"update_supplement":  updateSupplement,
	"update_preferences": updatePreferences,
	"update_meal_type":   updateMealType,
	"set_day_properties": setDayProperties,
	"set_food_labels":    setLabels("foods", "foodId", "chat_action_set_food_labels", "Food"),
	"set_recipe_labels":  setLabels("recipes", "recipeId", "chat_action_set_recipe_labels", "Recipe"),
}

// BuildActionPreview is what a confirmation card shows, built from the user's
// current data, and the exact input that runs once the user approves.
func BuildActionPreview(ctx context.Context, name string, input *js.Object, c PreviewContext) (PreviewResult, error) {
	build := previewBuilders[name]
	if build == nil {
		build = fieldPreviewBuilders[name]
	}
	if build == nil {
		build = genericWrite(name)
	}
	built, err := build(ctx, input, c)
	if err != nil || built.Error != "" || len(built.Preview.Details) <= MaxPreviewDetails {
		return built, err
	}
	return refused("This change needs " + number(len(built.Preview.Details)) + " lines to show the user, more than the " +
		number(MaxPreviewDetails) + " a confirmation holds. Split it into smaller calls and confirm each one.")
}
