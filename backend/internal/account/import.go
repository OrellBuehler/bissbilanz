package account

import (
	"context"
	"errors"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/imports"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/supplements"
	"github.com/OrellBuehler/bissbilanz/backend/internal/training"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zipfile"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// maxImportBytes also caps the inflated JSON, which is parsed whole before the
// row cap applies.
const (
	maxImportBytes = 20 * 1024 * 1024
	maxImportRows  = 100_000
	maxIssues      = 50
	maxSamples     = 5
	chunkSize      = 500
)

const wrongFileFoodPackage = "This is a food package — import it on the Foods page instead"

const (
	formatArchive   = "archive"
	formatWeightCSV = "weight-csv"
	formatSleepCSV  = "sleep-csv"
)

type section struct {
	Name     string `json:"name"`
	ToImport int    `json:"toImport"`
	Skipped  int    `json:"skipped"`
}

type summary struct {
	Mode      string          `json:"mode"`
	Format    string          `json:"format"`
	TotalRows int             `json:"totalRows"`
	Imported  int             `json:"imported"`
	Skipped   int             `json:"skipped"`
	Sections  []section       `json:"sections"`
	Samples   []string        `json:"samples"`
	Issues    []imports.Issue `json:"issues"`
}

type parsedImport struct {
	format string
	// data is the parsed importArchiveSchema, or what a CSV file stands for.
	data   *js.Object
	issues []imports.Issue
}

// IsZip is isZip.
func IsZip(b []byte) bool {
	return len(b) > 2 && b[0] == 0x50 && b[1] == 0x4b && (b[2] == 0x03 || b[2] == 0x05)
}

// ParseJSON is JSON.parse of a text decoded already: js.Parse would take a
// second byte order mark off.
func ParseJSON(content string) (any, error) {
	if strings.HasPrefix(content, "\uFEFF") {
		return nil, js.ErrJSON
	}
	return js.Parse([]byte(content))
}

func extractArchiveJSON(data []byte) (string, error) {
	if !IsZip(data) {
		return js.DecodeText(data), nil
	}
	// Only the JSON is inflated, and only below a cap, so a small upload cannot
	// expand into gigabytes.
	foodPackage := false
	files, err := zipfile.Unzip(data, func(m zipfile.Member) (bool, error) {
		if strings.HasSuffix(m.Name, "bissbilanz-foods.json") {
			foodPackage = true
		}
		return strings.HasSuffix(m.Name, "bissbilanz.json") && m.OriginalSize <= maxImportBytes, nil
	})
	if err != nil {
		return "", err
	}
	if len(files) == 0 {
		if foodPackage {
			return "", api.Fail(400, wrongFileFoodPackage)
		}
		return "", api.Fail(400, "The archive does not contain a readable bissbilanz.json")
	}
	return js.DecodeText(files[0].Data), nil
}

var (
	sleepHeader  = regexp.MustCompile(`bedtime|wake|duration|dauer|schlaf`)
	weightHeader = regexp.MustCompile(`weight|kg|gewicht`)
)

func detectCSVFormat(content string) string {
	header := strings.TrimPrefix(content, "\uFEFF")
	if line, _, found := strings.Cut(header, "\n"); found {
		header = strings.TrimSuffix(line, "\r")
	}
	header = js.ToLower(header)
	switch {
	case sleepHeader.MatchString(header):
		return formatSleepCSV
	case weightHeader.MatchString(header):
		return formatWeightCSV
	}
	return ""
}

func noon(date string) string { return date + "T12:00:00.000Z" }

func list(items []*js.Object) []any {
	out := make([]any, len(items))
	for i, item := range items {
		out[i] = item
	}
	return out
}

func orNil[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}

func issuePath(issue *js.Object) string {
	path, _ := issue.Get("path").([]any)
	parts := make([]string, len(path))
	for i, p := range path {
		switch v := p.(type) {
		case string:
			parts[i] = v
		case float64:
			parts[i] = js.NumberString(v)
		}
	}
	if joined := strings.Join(parts, "."); joined != "" {
		return joined
	}
	return "file"
}

// parseImportFile is parseImportFile; an empty hint leaves the format to be
// detected.
func parseImportFile(file *web.File, timeZone, hint string) (*parsedImport, error) {
	data := file.Bytes
	if len(data) > maxImportBytes {
		return nil, api.Fail(400, "File must be 20MB or smaller")
	}
	if len(data) == 0 {
		return nil, api.Fail(400, "The file is empty")
	}

	format := hint
	if format == "" {
		if IsZip(data) || strings.HasSuffix(js.ToLower(file.Name), ".json") {
			format = formatArchive
		} else if format = detectCSVFormat(js.DecodeText(data[:min(len(data), 4096)])); format == "" {
			format = formatArchive
		}
	}

	if format == formatArchive {
		return parseArchive(data)
	}
	content := js.DecodeText(data)
	if format == formatWeightCSV {
		result := imports.ParseWeightCSV(content)
		rows := make([]*js.Object, len(result.Rows))
		for i, row := range result.Rows {
			rows[i] = js.NewObject("entryDate", row.EntryDate, "weightKg", row.WeightKg, "notes", orNil(row.Notes),
				"loggedAt", noon(row.EntryDate))
		}
		return &parsedImport{format, js.NewObject("weightEntries", list(rows)), result.Issues}, nil
	}
	return parseSleep(content, timeZone)
}

func parseArchive(data []byte) (*parsedImport, error) {
	content, err := extractArchiveJSON(data)
	var parsed any
	if err == nil {
		parsed, err = ParseJSON(content)
	}
	if err != nil {
		var refused *api.Error
		if errors.As(err, &refused) {
			return nil, err
		}
		return nil, api.Fail(400, "Unrecognized file: expected a Bissbilanz export or a CSV file")
	}
	if object, ok := parsed.(*js.Object); ok && object.Get("format") == "bissbilanz.food-package" {
		return nil, api.Fail(400, wrongFileFoodPackage)
	}
	result, invalid := zod.ParseInto[*js.Object]("importArchiveSchema", parsed)
	if invalid != nil {
		issues := []imports.Issue{}
		for _, issue := range invalid.Issues[:min(len(invalid.Issues), maxIssues)] {
			message, _ := issue.Get("message").(string)
			issues = append(issues, imports.Issue{Row: 0, Message: issuePath(issue) + ": " + message})
		}
		return &parsedImport{formatArchive, js.NewObject(), issues}, nil
	}
	return &parsedImport{formatArchive, result, []imports.Issue{}}, nil
}

func parseSleep(content, timeZone string) (*parsedImport, error) {
	result := imports.ParseSleepCSV(content)
	issues := result.Issues
	converted := []*js.Object{}
	for index, row := range result.Rows {
		var failed error
		toInstant := func(value *string) *string {
			if value == nil {
				return nil
			}
			if imports.IsInstant(*value) {
				return value
			}
			instant, ok, err := imports.ZonedTimeToInstant(row.EntryDate, *value, timeZone)
			if err != nil {
				failed = err
			}
			if !ok {
				return nil
			}
			return &instant
		}
		present := func(value *string) bool { return value != nil && *value != "" }
		bedtime := toInstant(row.Bedtime)
		// A wake time at or before bedtime belongs to the next morning.
		wake := toInstant(row.WakeTime)
		if failed != nil {
			return nil, failed
		}
		if present(bedtime) && present(wake) {
			from, fromOK := js.ParseDate(*bedtime)
			to, toOK := js.ParseDate(*wake)
			if fromOK && toOK && !to.After(from) {
				next := js.ISOString(to.Add(24 * time.Hour))
				wake = &next
			}
		}
		if (present(row.Bedtime) && !present(bedtime)) || (present(row.WakeTime) && !present(wake)) {
			issues = append(issues, imports.Issue{Row: index + 2, Message: "Could not resolve bedtime or wake time"})
			continue
		}
		converted = append(converted, js.NewObject("entryDate", row.EntryDate, "durationMinutes", row.DurationMinutes,
			"quality", row.Quality, "bedtime", orNil(bedtime), "wakeTime", orNil(wake), "notes", orNil(row.Notes),
			"loggedAt", noon(row.EntryDate)))
	}
	return &parsedImport{formatSleepCSV, js.NewObject("sleepEntries", list(converted)), issues}, nil
}

func rowsFrom(data *js.Object, key string) []*js.Object {
	items, _ := data.Get(key).([]any)
	out := make([]*js.Object, 0, len(items))
	for _, item := range items {
		if row, ok := item.(*js.Object); ok {
			out = append(out, row)
		}
	}
	return out
}

func str(row *js.Object, key string) string {
	s, _ := row.Get(key).(string)
	return s
}

// value is row[key] ?? fallback.
func value(row *js.Object, key string, fallback any) any {
	if v := row.Get(key); !js.IsNullish(v) {
		return v
	}
	return fallback
}

// toDate takes the fallback for a value that is missing or no date.
func toDate(value any, fallback time.Time) time.Time {
	s, _ := value.(string)
	if s == "" {
		return fallback
	}
	if t, ok := js.ParseDate(s); ok {
		return t
	}
	return fallback
}

func noonOf(date string) time.Time {
	t, _ := js.ParseDate(noon(date))
	return t
}

func dedupeBy(rows []*js.Object, key string) []*js.Object {
	seen := make(map[string]bool, len(rows))
	return filter(rows, func(row *js.Object) bool {
		value := str(row, key)
		if seen[value] {
			return false
		}
		seen[value] = true
		return true
	})
}

func filter(rows []*js.Object, keep func(*js.Object) bool) []*js.Object {
	out := []*js.Object{}
	for _, row := range rows {
		if keep(row) {
			out = append(out, row)
		}
	}
	return out
}

func pluck(rows []*js.Object, key string) []string {
	out := make([]string, len(rows))
	for i, row := range rows {
		out[i] = str(row, key)
	}
	return out
}

// collect runs a lookup for each slice of 1000 values.
func collect[T any](ctx context.Context, values []string, query func(part []string) db.Frag) ([]T, error) {
	var out []T
	for part := range slices.Chunk(values, 1000) {
		rows, err := db.All[T](ctx, app.DB(), query(part))
		if err != nil {
			return nil, err
		}
		out = append(out, rows...)
	}
	return out, nil
}

type ids map[string]bool

func (s ids) addAll(rows []*js.Object) ids {
	for _, row := range rows {
		s[str(row, "id")] = true
	}
	return s
}

type owners struct{ owned, foreign ids }

func (o owners) unknown(row *js.Object) bool {
	return !o.owned[str(row, "id")] && !o.foreign[str(row, "id")]
}

func splitOwnership(ctx context.Context, userID, table string, rows []*js.Object) (owners, error) {
	type owned struct {
		ID     string `db:"id"`
		UserID string `db:"user_id"`
	}
	found, err := collect[owned](ctx, pluck(rows, "id"), func(part []string) db.Frag {
		return db.F("select id, user_id from "+table+" where ?", db.In(db.Raw("id"), part))
	})
	out := owners{ids{}, ids{}}
	for _, row := range found {
		if row.UserID == userID {
			out.owned[row.ID] = true
		} else {
			out.foreign[row.ID] = true
		}
	}
	return out, err
}

// emptyDay is a stored day that carries nothing.
const emptyDay = "is_fasting_day = false and notes is null and water_ml is null and activity_calories is null and activity_note is null"

func existingDates(ctx context.Context, userID, table, column, ignored string, dates []string) (ids, error) {
	found, err := collect[string](ctx, dates, func(part []string) db.Frag {
		return db.F("select "+column+" from "+table+" where user_id = ? and ? and not ("+ignored+")",
			userID, db.In(db.Raw(column), part))
	})
	out := ids{}
	for _, date := range found {
		out[date] = true
	}
	return out, err
}

func isEmptyDay(row *js.Object) bool {
	fasting, _ := row.Get("isFastingDay").(bool)
	return !fasting && js.IsNullish(row.Get("notes")) && js.IsNullish(row.Get("waterMl")) &&
		js.IsNullish(row.Get("activityCalories")) && js.IsNullish(row.Get("activityNote"))
}

type plan struct {
	issues                []imports.Issue
	sections              []section
	samples               []string
	foods                 []*js.Object
	recipes               []*js.Object
	recipeIngredients     []*js.Object
	recipeSteps           []*js.Object
	supplements           []*js.Object
	supplementIngredients []*js.Object
	entries               []*js.Object
	weight                []*js.Object
	sleep                 []*js.Object
	days                  []*js.Object
	reminders             []*js.Object
	training              []newTraining
}

type newTraining struct {
	kind *training.Kind
	rows []*js.Object
}

var trainingSections = []struct {
	kind *training.Kind
	key  string
}{
	{training.Exercise, "trainingExercises"},
	{training.Plan, "trainingPlans"},
	{training.Goal, "trainingGoals"},
	{training.Session, "trainingSessions"},
	{training.Measurement, "trainingMeasurements"},
}

func (p *plan) issue(message string) {
	p.issues = append(p.issues, imports.Issue{Row: 0, Message: message})
}

func (p *plan) sample(line string) {
	if len(p.samples) < maxSamples {
		p.samples = append(p.samples, line)
	}
}

func head(rows []*js.Object) []*js.Object { return rows[:min(len(rows), maxSamples)] }

func number(row *js.Object, key string) float64 {
	n, _ := row.Get(key).(float64)
	return n
}

// planImport resolves which rows are new, which exist already (skipped, so that
// a second import changes nothing) and which references the user does not own.
func planImport(ctx context.Context, userID string, data *js.Object) (*plan, error) {
	p := &plan{issues: []imports.Issue{}, sections: []section{}, samples: []string{}}

	foodRows := dedupeBy(rowsFrom(data, "foods"), "id")
	recipeRows := dedupeBy(rowsFrom(data, "recipes"), "id")
	supplementRows := dedupeBy(rowsFrom(data, "supplements"), "id")
	reminderRows := dedupeBy(rowsFrom(data, "reminders"), "id")

	foodState, err := splitOwnership(ctx, userID, "foods", foodRows)
	if err != nil {
		return nil, err
	}
	recipeState, err := splitOwnership(ctx, userID, "recipes", recipeRows)
	if err != nil {
		return nil, err
	}
	supplementState, err := splitOwnership(ctx, userID, "supplements", supplementRows)
	if err != nil {
		return nil, err
	}
	reminderState, err := splitOwnership(ctx, userID, "reminders", reminderRows)
	if err != nil {
		return nil, err
	}

	candidateFoods := filter(foodRows, foodState.unknown)

	// (user, barcode) is unique. A candidate whose barcode is taken would be
	// dropped while entries and ingredients still pointed at it, so they are
	// pointed at the food that stays.
	type owner struct {
		ID          string  `db:"id"`
		Barcode     string  `db:"barcode"`
		ServingSize float64 `db:"serving_size"`
		ServingUnit string  `db:"serving_unit"`
	}
	type move struct{ source, target owner }
	remap := map[string]move{}
	barcodeOwner := map[string]owner{}
	var barcodes []string
	seenBarcodes := ids{}
	for _, row := range candidateFoods {
		if code := js.Trim(str(row, "barcode")); code != "" && !seenBarcodes[code] {
			seenBarcodes[code] = true
			barcodes = append(barcodes, code)
		}
	}
	taken, err := collect[owner](ctx, barcodes, func(part []string) db.Frag {
		return db.F("select id, barcode, serving_size, serving_unit from foods where user_id = ? and barcode is not null and ?",
			userID, db.In(db.Raw("barcode"), part))
	})
	if err != nil {
		return nil, err
	}
	for _, row := range taken {
		barcodeOwner[row.Barcode] = row
	}
	p.foods = filter(candidateFoods, func(row *js.Object) bool {
		barcode := js.Trim(str(row, "barcode"))
		if barcode == "" {
			return true
		}
		food := owner{str(row, "id"), barcode, number(row, "servingSize"), str(row, "servingUnit")}
		if existing, ok := barcodeOwner[barcode]; ok {
			remap[food.ID] = move{food, existing}
			p.issue(`Food "` + str(row, "name") + `" reuses the existing food with barcode ` + barcode)
			return false
		}
		barcodeOwner[barcode] = food
		return true
	})
	remapServings := func(row *js.Object) *js.Object {
		food, ok := remap[str(row, "foodId")]
		if !ok {
			return row
		}
		factor := foods.ServingsRescaleFactor(food.source.ServingSize, food.source.ServingUnit,
			food.target.ServingSize, food.target.ServingUnit)
		return row.Clone().Set("foodId", food.target.ID).Set("servings", number(row, "servings")*factor)
	}
	remapQuantity := func(row *js.Object) *js.Object {
		food, ok := remap[str(row, "foodId")]
		if !ok {
			return row
		}
		row = row.Clone().Set("foodId", food.target.ID)
		unit := str(row, "servingUnit")
		if nutrition.SameDimension(unit, food.target.ServingUnit) {
			return row
		}
		base := "ml"
		if nutrition.Dimension(food.target.ServingUnit) == "mass" {
			base = "g"
		}
		return row.Set("quantity", nutrition.BaseUnits(number(row, "quantity"), unit)).Set("servingUnit", base)
	}
	candidateRecipes := filter(recipeRows, recipeState.unknown)
	p.supplements = filter(supplementRows, supplementState.unknown)
	p.reminders = filter(reminderRows, reminderState.unknown)

	for _, row := range foodRows {
		if foodState.foreign[str(row, "id")] {
			p.issue(`Food "` + str(row, "name") + `" conflicts with another account's record`)
		}
	}

	usableFoods := ids{}.addAll(p.foods)
	for id := range foodState.owned {
		usableFoods[id] = true
	}
	for _, row := range taken {
		usableFoods[row.ID] = true
	}
	usableSupplements := ids{}.addAll(p.supplements)
	for id := range supplementState.owned {
		usableSupplements[id] = true
	}

	for _, row := range head(p.foods) {
		p.sample(str(row, "name") + " (" + js.NumberString(number(row, "calories")) + " kcal)")
	}

	// Ingredients are made only for what this import adds.
	candidateRecipeIDs := ids{}.addAll(candidateRecipes)
	newSupplementIDs := ids{}.addAll(p.supplements)
	children := func(key, parent string, parents ids, remapped func(*js.Object) *js.Object) []*js.Object {
		out := []*js.Object{}
		for _, row := range rowsFrom(data, key) {
			if row = remapped(row); parents[str(row, parent)] && usableFoods[str(row, "foodId")] {
				out = append(out, row)
			}
		}
		return out
	}
	p.recipeIngredients = children("recipeIngredients", "recipeId", candidateRecipeIDs, remapQuantity)
	// A recipe without a usable ingredient is skipped rather than imported empty.
	withIngredients := ids{}
	for _, row := range p.recipeIngredients {
		withIngredients[str(row, "recipeId")] = true
	}
	p.recipes = filter(candidateRecipes, func(row *js.Object) bool {
		if withIngredients[str(row, "id")] {
			return true
		}
		p.issue(`Recipe "` + str(row, "name") + `" has no usable ingredients`)
		return false
	})
	usableRecipes := ids{}.addAll(p.recipes)
	for id := range recipeState.owned {
		usableRecipes[id] = true
	}
	newRecipeIDs := ids{}.addAll(p.recipes)
	p.recipeSteps = filter(rowsFrom(data, "recipeSteps"), func(row *js.Object) bool { return newRecipeIDs[str(row, "recipeId")] })
	p.supplementIngredients = children("supplementIngredients", "supplementId", newSupplementIDs, remapServings)

	entryRows := dedupeBy(rowsFrom(data, "entries"), "id")
	for i, row := range entryRows {
		entryRows[i] = remapServings(row)
	}
	found, err := collect[string](ctx, pluck(entryRows, "id"), func(part []string) db.Frag {
		return db.F("select id from food_entries where ?", db.In(db.Raw("id"), part))
	})
	if err != nil {
		return nil, err
	}
	existingEntries := ids{}
	for _, id := range found {
		existingEntries[id] = true
	}
	p.entries = filter(entryRows, func(row *js.Object) bool {
		food, recipe, supplement := str(row, "foodId"), str(row, "recipeId"), str(row, "supplementId")
		on := "Entry on " + str(row, "date")
		switch {
		case existingEntries[str(row, "id")]:
			return false
		case food != "" && !usableFoods[food]:
			p.issue(on + " references an unknown food")
			return false
		case recipe != "" && !usableRecipes[recipe]:
			p.issue(on + " references an unknown recipe")
			return false
		case supplement != "" && !usableSupplements[supplement]:
			return false
		// food_entries_has_source would abort the whole transaction.
		case food == "" && recipe == "" && js.IsNullish(row.Get("quickCalories")):
			p.issue(on + " has no food, recipe or calories")
			return false
		}
		return true
	})

	weightRows := dedupeBy(rowsFrom(data, "weightEntries"), "entryDate")
	sleepRows := dedupeBy(rowsFrom(data, "sleepEntries"), "entryDate")
	dayRows := dedupeBy(rowsFrom(data, "dayProperties"), "date")

	weightDates, err := existingDates(ctx, userID, "weight_entries", "entry_date", "false", pluck(weightRows, "entryDate"))
	if err != nil {
		return nil, err
	}
	sleepDates, err := existingDates(ctx, userID, "sleep_entries", "entry_date", "false", pluck(sleepRows, "entryDate"))
	if err != nil {
		return nil, err
	}
	dayDates, err := existingDates(ctx, userID, "day_properties", "date", emptyDay, pluck(dayRows, "date"))
	if err != nil {
		return nil, err
	}

	p.weight = filter(weightRows, func(row *js.Object) bool { return !weightDates[str(row, "entryDate")] })
	p.sleep = filter(sleepRows, func(row *js.Object) bool { return !sleepDates[str(row, "entryDate")] })
	p.days = filter(dayRows, func(row *js.Object) bool { return !dayDates[str(row, "date")] && !isEmptyDay(row) })

	// The limit of five counts across the kinds of rows.
	for _, row := range head(p.weight) {
		p.sample(str(row, "entryDate") + " — " + js.NumberString(number(row, "weightKg")) + " kg")
	}
	for _, row := range head(p.sleep) {
		minutes := number(row, "durationMinutes")
		p.sample(str(row, "entryDate") + " — " + js.NumberString(math.Floor(minutes/60)) + "h " +
			js.NumberString(math.Mod(minutes, 60)) + "m, quality " + js.NumberString(number(row, "quality")))
	}

	add := func(name string, total, planned []*js.Object) {
		if len(total) > 0 {
			p.sections = append(p.sections, section{name, len(planned), len(total) - len(planned)})
		}
	}
	add("foods", foodRows, p.foods)
	add("recipes", recipeRows, p.recipes)
	add("supplements", supplementRows, p.supplements)
	add("entries", entryRows, p.entries)
	add("weight", weightRows, p.weight)
	add("sleep", sleepRows, p.sleep)
	add("dayProperties", dayRows, p.days)
	add("reminders", reminderRows, p.reminders)

	// Ids are unique per user, so another account's row never stands in the way.
	for _, section := range trainingSections {
		rows := dedupeBy(rowsFrom(data, section.key), "id")
		found, err := collect[string](ctx, pluck(rows, "id"), func(part []string) db.Frag {
			return db.F("select id from "+section.kind.Table.Name+" where user_id = ? and ?", userID, db.In(db.Raw("id"), part))
		})
		if err != nil {
			return nil, err
		}
		existing := ids{}
		for _, id := range found {
			existing[id] = true
		}
		added := filter(rows, func(row *js.Object) bool { return !existing[str(row, "id")] })
		add(section.key, rows, added)
		p.training = append(p.training, newTraining{section.kind, added})
	}
	return p, nil
}

var countedKeys = []string{"foods", "recipes", "recipeIngredients", "recipeSteps", "supplements", "supplementIngredients", "entries", "weightEntries", "sleepEntries", "dayProperties", "reminders",
	"trainingExercises", "trainingPlans", "trainingGoals", "trainingSessions", "trainingMeasurements"}

func insert(ctx context.Context, tx *db.Tx, t *db.Table, rows []*js.Object, ignoreConflicts bool,
	values func(*js.Object) (*js.Object, error),
) error {
	for part := range slices.Chunk(rows, chunkSize) {
		out := make([]*js.Object, len(part))
		for i, row := range part {
			v, err := values(row)
			if err != nil {
				return err
			}
			out[i] = v
		}
		stmt := db.InsertInto(t, out...)
		if ignoreConflicts {
			stmt = stmt.Append(db.Raw("on conflict do nothing"))
		}
		if _, err := db.Exec(ctx, tx, stmt); err != nil {
			return err
		}
	}
	return nil
}

// picked is a row made of the named keys, null for a missing one, and more.
func picked(row *js.Object, keys []string, more ...any) *js.Object {
	out := js.NewObject(more...)
	for _, key := range keys {
		out.Set(key, value(row, key, nil))
	}
	return out
}

// instantOrNil is `value ? new Date(value) : null`; an unreadable value fails
// the import, as writing an Invalid Date does.
func instantOrNil(value any) (any, error) {
	s, _ := value.(string)
	if s == "" {
		return nil, nil
	}
	t, ok := js.ParseDate(s)
	if !ok {
		return nil, errors.New("Invalid time value")
	}
	return t, nil
}

func write(ctx context.Context, userID string, p *plan) error {
	now := clock.Now()
	plain := func(values func(*js.Object) *js.Object) func(*js.Object) (*js.Object, error) {
		return func(row *js.Object) (*js.Object, error) { return values(row), nil }
	}
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		steps := []func() error{
			func() error {
				return insert(ctx, tx, db.Foods, p.foods, true, plain(func(row *js.Object) *js.Object {
					var barcode any
					if code := js.Trim(str(row, "barcode")); code != "" {
						barcode = code
					}
					return row.Clone().Set("userId", userID).
						Set("barcode", barcode).
						Set("isFavorite", value(row, "isFavorite", false)).
						Set("novaGroup", value(row, "novaGroup", nil)).
						Set("imageUrl", nil).
						Set("createdAt", toDate(row.Get("createdAt"), now)).
						Set("updatedAt", now)
				}))
			},
			func() error {
				return insert(ctx, tx, db.Recipes, p.recipes, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"id", "name", "totalServings", "rating", "ratingNote", "cookedWeight"},
						"userId", userID, "isFavorite", value(row, "isFavorite", false), "imageUrl", nil,
						"createdAt", toDate(row.Get("createdAt"), now), "updatedAt", now)
				}))
			},
			func() error {
				return insert(ctx, tx, db.RecipeIngredients, p.recipeIngredients, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"recipeId", "foodId", "quantity", "servingUnit", "sortOrder"})
				}))
			},
			func() error {
				return insert(ctx, tx, db.RecipeSteps, p.recipeSteps, false, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"recipeId", "sortOrder", "text"}, "imageUrl", nil)
				}))
			},
			func() error {
				return insert(ctx, tx, db.Supplements, p.supplements, true, func(row *js.Object) (*js.Object, error) {
					columns, err := supplements.ResolveScheduleWrite(js.NewObject("scheduleRule", row.Get("scheduleRule"),
						"scheduleType", row.Get("scheduleType"), "scheduleDays", value(row, "scheduleDays", nil)), nil)
					if err != nil {
						return nil, err
					}
					return picked(row, []string{"id", "name", "scheduleStartDate", "timeOfDay", "reminderTimes"},
						"userId", userID, "isActive", value(row, "isActive", true), "sortOrder", value(row, "sortOrder", 0.0),
						"createdAt", now, "updatedAt", now).Assign(columns), nil
				})
			},
			func() error {
				return insert(ctx, tx, db.SupplementIngredients, p.supplementIngredients, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"supplementId", "foodId", "servings", "sortOrder"})
				}))
			},
			func() error {
				return insert(ctx, tx, db.FoodEntries, p.entries, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"id", "foodId", "recipeId", "supplementId", "date", "mealType", "servings", "notes",
						"quickName", "quickCalories", "quickProtein", "quickCarbs", "quickFat", "quickFiber", "quickNutrients"},
						"userId", userID, "eatenAt", toDate(row.Get("eatenAt"), noonOf(str(row, "date"))),
						"createdAt", now, "updatedAt", now)
				}))
			},
			func() error {
				return insert(ctx, tx, db.WeightEntries, p.weight, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"entryDate", "weightKg", "notes"}, "userId", userID,
						"loggedAt", toDate(row.Get("loggedAt"), noonOf(str(row, "entryDate"))), "createdAt", now, "updatedAt", now)
				}))
			},
			func() error {
				return insert(ctx, tx, db.SleepEntries, p.sleep, true, func(row *js.Object) (*js.Object, error) {
					bedtime, err := instantOrNil(row.Get("bedtime"))
					if err != nil {
						return nil, err
					}
					wake, err := instantOrNil(row.Get("wakeTime"))
					if err != nil {
						return nil, err
					}
					return picked(row, []string{"entryDate", "durationMinutes", "quality", "wakeUps", "sleepLatencyMinutes",
						"deepSleepMinutes", "lightSleepMinutes", "remSleepMinutes", "notes"},
						"userId", userID, "bedtime", bedtime, "wakeTime", wake, "source", value(row, "source", "import"),
						"loggedAt", toDate(row.Get("loggedAt"), noonOf(str(row, "entryDate"))), "createdAt", now, "updatedAt", now), nil
				})
			},
			func() error {
				for part := range slices.Chunk(p.days, chunkSize) {
					if _, err := db.Exec(ctx, tx, db.F("delete from day_properties where user_id = ? and ? and "+emptyDay,
						userID, db.In(db.Raw("date"), pluck(part, "date")))); err != nil {
						return err
					}
				}
				return nil
			},
			func() error {
				return insert(ctx, tx, db.DayProperties, p.days, true, plain(func(row *js.Object) *js.Object {
					return picked(row, []string{"date", "isFastingDay", "notes", "waterMl", "activityCalories",
						"activityCaloriesSource", "activityNote"}, "userId", userID, "createdAt", now, "updatedAt", now)
				}))
			},
			func() error {
				return insert(ctx, tx, db.Reminders, p.reminders, true, plain(func(row *js.Object) *js.Object {
					var meal any
					if str(row, "kind") == "meal" {
						meal = value(row, "mealType", nil)
					}
					return picked(row, []string{"id", "kind", "time", "weekdays"}, "userId", userID, "mealType", meal,
						"enabled", value(row, "enabled", true), "createdAt", now, "updatedAt", now)
				}))
			},
			func() error {
				for _, added := range p.training {
					if err := insert(ctx, tx, added.kind.Table, added.rows, true, func(row *js.Object) (*js.Object, error) {
						columns, err := added.kind.Columns(row)
						if err != nil {
							return nil, err
						}
						return columns.Set("userId", userID).Set("id", row.Get("id")).Set("createdAt", now).Set("updatedAt", now), nil
					}); err != nil {
						return err
					}
				}
				return nil
			},
		}
		for _, step := range steps {
			if err := step(); err != nil {
				return err
			}
		}
		return nil
	})
}

// runImport previews or commits a parsed file.
func runImport(ctx context.Context, userID string, parsed *parsedImport, mode string) (*summary, error) {
	total := 0
	for _, key := range countedKeys {
		items, _ := parsed.data.Get(key).([]any)
		total += len(items)
	}
	if total > maxImportRows {
		return nil, api.Fail(400, "File contains too many rows (max 100000)")
	}

	p, err := planImport(ctx, userID, parsed.data)
	if err != nil {
		return nil, err
	}
	issues := slices.Concat(parsed.issues, p.issues)
	issues = issues[:min(len(issues), maxIssues)]
	if issues == nil {
		issues = []imports.Issue{}
	}
	out := &summary{Mode: mode, Format: parsed.format, TotalRows: total, Sections: p.sections, Samples: p.samples, Issues: issues}
	toImport := 0
	for _, s := range p.sections {
		toImport += s.ToImport
		out.Skipped += s.Skipped
	}
	if mode == "preview" {
		return out, nil
	}
	if err := write(ctx, userID, p); err != nil {
		return nil, err
	}
	out.Imported = toImport
	return out, nil
}
