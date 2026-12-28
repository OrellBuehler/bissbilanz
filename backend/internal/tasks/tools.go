package tasks

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods/adopt"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const (
	toolResultMaxChars = 8000
	swissToolResults   = 8
	swissToolBudget    = 20 * time.Second
)

// The tool definitions of each combination, as backend/tools/export-task-tools.ts
// writes them from the originals.
//
//go:embed tools.json
var toolsJSON []byte

var toolSets = sync.OnceValue(func() *js.Object {
	parsed, err := js.Parse(toolsJSON)
	if err != nil {
		panic("tasks: tools.json: " + err.Error())
	}
	return object(parsed)
})

func toolSet(kind string, nutrientDatabase, createFoods bool) []any {
	flag := map[bool]string{false: "false", true: "true"}
	tools, _ := toolSets().Get(kind + ":" + flag[nutrientDatabase] + ":" + flag[createFoods]).([]any)
	return tools
}

func taskTools(nutrientDatabase, createFoods bool) []any {
	return toolSet("task", nutrientDatabase, createFoods)
}

type toolTask struct {
	id, date string
	mealType *string
	eatenAt  *time.Time
}

// toolContext is TaskToolContext: what the tools of one conversation share.
type toolContext struct {
	userID   string
	task     toolTask
	mode     string
	timeZone string
	locale   *string
	fence    Fence
	// How often each entry was logged in this run, by the hash of its payload.
	seen map[string]int
	// Foods staged in REVIEW mode or a correction, by their provisional id.
	foods        *js.Object
	createdFoods map[string]*js.Object
	// FoodData Central records the model looked at in this run, by fdcId.
	nutrientRecords map[float64]bool
	// Swiss Food Composition Database records the model looked at, by swissFoodId.
	swissRecords map[float64]*db.SwissFoodsRow
	// create_food calls already refused once; an unchanged repeat goes through.
	warned map[string]bool
	// Open Food Facts products the model looked at, by barcode.
	offHints                  map[string]offHint
	realServings, createFoods bool
	// Done when the run is to stop.
	signal context.Context
	// What create_food says about a food it only stages; "" for the review note.
	provisionalNote string
}

func newToolContext() *toolContext {
	return &toolContext{
		seen: map[string]int{}, foods: js.NewObject(), createdFoods: map[string]*js.Object{},
		nutrientRecords: map[float64]bool{}, swissRecords: map[float64]*db.SwissFoodsRow{},
		warned: map[string]bool{}, offHints: map[string]offHint{},
	}
}

func isTerminalTool(name string) bool { return name == "complete_ai_task" || name == "dismiss_ai_task" }

// toolInputError is ToolInputError: a call the model has to fix.
type toolInputError struct {
	message string
	details []any
}

func (e *toolInputError) Error() string { return e.message }

func refuse(message string, details ...any) error { return &toolInputError{message, details} }

var foodFields = []string{"id", "name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat",
	"fiber", "labels", "recentlyUsed"}

var foodResultFields = []string{"name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber"}

func pick(source *js.Object, fields []string) *js.Object {
	out := js.NewObject()
	for _, key := range fields {
		if value, ok := source.Lookup(key); ok {
			out.Set(key, value)
		}
	}
	return out
}

var barcodeOmit = []string{"image", "ingredient", "additives", "categories", "nutriscore", "novagroup"}

func trimmedFields(result *js.Object) *js.Object {
	out := js.NewObject()
	result.Each(func(key string, value any) {
		lower := strings.ToLower(key)
		if value != nil && !slices.ContainsFunc(barcodeOmit, func(word string) bool { return strings.Contains(lower, word) }) {
			out.Set(key, value)
		}
	})
	return out
}

var offSaveHint = map[bool]string{
	true:  "Not saved. If the user will likely eat it again, save it with create_food and the barcode; otherwise log a quick entry. The values are per nutritionBasis, not per serving: scale them to the serving you store.",
	false: "Not saved. Log a quick entry. The values are per nutritionBasis, not per serving: scale them to the amount eaten.",
}

// offProductView is an Open Food Facts product as the model sees it: its values
// are per 100 g or 100 ml, which it says instead of the 100 g serving the
// mapping fills in, and a serving printed on the pack comes with the factor.
func offProductView(product *js.Object, c *toolContext) *js.Object {
	out := trimmedFields(product)
	out.Delete("servingSize")
	out.Delete("servingUnit")
	hint := servingHintOf(product)
	out.Set("nutritionBasis", when(hint.liquid, "per 100 ml", "per 100 g"))
	if c.realServings && hint.suggested != nil {
		out.Set("suggestedServing", js.NewObject(
			"servingSize", hint.suggested.Amount,
			"servingUnit", hint.suggested.Unit,
			"multiplyValuesBy", js.Round(hint.suggested.Amount/100*1000)/1000,
			"because", when(hint.suggested.kind == "container",
				"single-serve container: the whole container is one serving", "the serving printed on the pack"),
		))
	}
	return out
}

func rememberOffProduct(c *toolContext, product *js.Object) {
	if barcode := str(product.Get("barcode")); barcode != "" {
		c.offHints[js.Trim(barcode)] = offHintOf(product)
	}
}

func barcodeResult(result *js.Object, c *toolContext) *js.Object {
	if str(result.Get("source")) != "openfoodfacts" {
		return trimmedFields(result)
	}
	rememberOffProduct(c, result)
	return offProductView(result, c).Set("hint", offSaveHint[c.createFoods])
}

// num is Number(v ?? 0) of a number or nothing.
func num(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	}
	return 0
}

func perServing(value any, servings float64) float64 {
	if servings > 0 {
		return js.Round(num(value)/servings*100) / 100
	}
	return 0
}

// jsonObject is a value as JSON would carry it.
func jsonObject(v any) (*js.Object, error) {
	parsed, err := js.Parse(js.Stringify(v))
	if err != nil {
		return nil, err
	}
	o := object(parsed)
	if o == nil {
		o = js.NewObject()
	}
	return o, nil
}

var defaultMealTime = map[string]string{"Breakfast": "08:00", "Lunch": "12:30", "Dinner": "19:00", "Snacks": "15:30"}

func instantToISO(ctx context.Context, expression db.Frag) (string, error) {
	ms, err := db.One[float64](ctx, app.DB(), db.F("select (extract(epoch from ?) * 1000)::float8 as ms", expression))
	if err != nil {
		return "", err
	}
	return js.ISOString(js.FromMillis(*ms)), nil
}

func resolveEatenAt(ctx context.Context, c *toolContext, mealType string, value *string) (string, error) {
	if c.task.eatenAt != nil {
		return js.ISOString(*c.task.eatenAt), nil
	}
	if value != nil && *value != "" {
		if _, invalid := zod.Parse("task:eatenAt", *value); invalid != nil {
			return "", refuse("eatenAt must be an ISO 8601 timestamp with a UTC offset")
		}
		return instantToISO(ctx, foods.EatenAtOnDate(db.F("?::timestamptz", *value), c.task.date, c.timeZone))
	}
	at, ok := defaultMealTime[mealType]
	if !ok {
		at = "12:00"
	}
	return instantToISO(ctx, db.F("((?::date + ?::time) at time zone ?)", c.task.date, at, c.timeZone))
}

func canonical(value any) any {
	switch v := value.(type) {
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			out[i] = canonical(item)
		}
		return out
	case *js.Object:
		keys := slices.Clone(v.Keys())
		slices.SortStableFunc(keys, intl.LocaleCompare)
		out := js.NewObject()
		for _, key := range keys {
			out.Set(key, canonical(v.Get(key)))
		}
		return out
	}
	return value
}

func hashPayload(payload *js.Object) string {
	sum := sha256.Sum256(js.Stringify(canonical(payload)))
	return hex.EncodeToString(sum[:])
}

func parseSchema(name string, v any) (*js.Object, error) {
	parsed, invalid := zod.Parse(name, v)
	if invalid != nil {
		return nil, invalid
	}
	return object(parsed), nil
}

type filledFood struct {
	data, source *js.Object
}

// without are the values the model did not give itself.
func without(values, explicit *js.Object) *js.Object {
	out := js.NewObject()
	values.Each(func(key string, value any) {
		if !explicit.Has(key) {
			out.Set(key, value)
		}
	})
	return out
}

func servingMacros(data *js.Object) fooddata.ServingMacros {
	return fooddata.ServingMacros{Calories: num(data.Get("calories")), Protein: num(data.Get("protein")),
		Carbs: num(data.Get("carbs")), Fat: num(data.Get("fat"))}
}

func mismatch(data *js.Object, comparison fooddata.Comparison, id float64, name, zero string) error {
	return refuse("Your "+strings.Join(comparison.Mismatched, ", ")+" for "+js.NumberString(num(data.Get("servingSize")))+" "+
		str(data.Get("servingUnit"))+" do not match record "+js.NumberString(id)+` "`+name+
		`" scaled to that serving. Nothing was created. If you took these numbers from the database, use recordPerServing instead. If they come from a label or Open Food Facts, keep them and pick another record or pass `+zero+" 0.",
		"recordPerServing", comparison.RecordPerServing)
}

func filled(data, explicit, values, source *js.Object) (*filledFood, error) {
	source.Set("filled", values.Len())
	if explicit.Len() > 0 {
		source.Set("keptYourValues", explicit.Len())
	}
	parsed, err := parseSchema("foodCreateSchema", data.Clone().Assign(values))
	if err != nil {
		return nil, err
	}
	return &filledFood{parsed, source}, nil
}

func fillFromDatabase(data *js.Object, fdcID float64, explicit *js.Object, c *toolContext) (*filledFood, error) {
	id := js.NumberString(fdcID)
	if !c.nutrientRecords[fdcID] {
		return nil, refuse("fdcId " + id + " did not come from search_nutrient_database in this task. Search first and pass one of its fdcIds, or pass 0.")
	}
	scale, ok := fooddata.ServingScale(num(data.Get("servingSize")), str(data.Get("servingUnit")))
	if !ok {
		return nil, refuse("A nutrient database record can only be applied to a serving given in g, kg, oz or lb, not " +
			str(data.Get("servingUnit")) + ". Nothing was created. Give the serving by weight, or pass fdcId 0.")
	}
	record, err := fooddata.GetFood(c.signal, c.userID, fdcID)
	if err != nil {
		return nil, err
	}
	comparison := fooddata.Compare(record.Per100g, servingMacros(data), scale)
	if !comparison.Matches {
		return nil, mismatch(data, comparison, fdcID, record.Description, "fdcId")
	}
	source := js.NewObject("database", fooddata.SourceName, "fdcId", fdcID, "description", record.Description,
		"dataType", record.DataType)
	return filled(data, explicit, without(fooddata.ScaleNutrients(record, scale), explicit), source)
}

func swissValues(record *db.SwissFoodsRow) *js.Object {
	o := object(record.Nutrients)
	if o == nil {
		o = js.NewObject()
	}
	return o
}

func swissMacros(record *db.SwissFoodsRow) fooddata.Macros {
	values := swissValues(record)
	value := func(key string) *float64 {
		if n, ok := values.Get(key).(float64); ok {
			return &n
		}
		return nil
	}
	return fooddata.Macros{Calories: value("calories"), Protein: value("protein"), Carbs: value("carbs"),
		Fat: value("fat"), Fiber: value("fiber")}
}

func fillFromSwiss(data *js.Object, swissFoodID float64, explicit *js.Object, c *toolContext) (*filledFood, error) {
	id := js.NumberString(swissFoodID)
	record := c.swissRecords[swissFoodID]
	if record == nil {
		return nil, refuse("swissFoodId " + id + " did not come from search_swiss_food_database in this task. Search first and pass one of its swissFoodIds, or pass 0.")
	}
	scale, ok := adopt.ServingScale(num(data.Get("servingSize")), str(data.Get("servingUnit")))
	if !ok {
		return nil, refuse("A Swiss Food Composition Database record can only be applied to a serving given in g, kg, oz or lb, not " +
			str(data.Get("servingUnit")) + ". Nothing was created. Give the serving by weight, or pass swissFoodId 0.")
	}
	comparison := fooddata.Compare(swissMacros(record), servingMacros(data), scale)
	if !comparison.Matches {
		return nil, mismatch(data, comparison, swissFoodID, record.Name, "swissFoodId")
	}
	values := without(adopt.MergeNutrients(js.NewObject(), record, scale), explicit)
	// The food keeps the database as its source, the way an adopted one does.
	brand := str(data.Get("brand"))
	if js.Trim(brand) == "" {
		brand = swissfoods.SourceNames[swissfoods.Lang(record.Lang)]
	}
	source := js.NewObject("database", swissfoods.SourceNames["en"], "url", swissfoods.SourceURL,
		"swissFoodId", swissFoodID, "name", record.Name)
	source.Set("filled", values.Len())
	if explicit.Len() > 0 {
		source.Set("keptYourValues", explicit.Len())
	}
	parsed, err := parseSchema("foodCreateSchema", data.Clone().Set("brand", brand).Assign(values))
	if err != nil {
		return nil, err
	}
	return &filledFood{parsed, source}, nil
}

// swissNotApplied says why a swissFoodId fills nothing for this food, "" when
// it applies.
func swissNotApplied(data *js.Object, swissFoodID float64) string {
	kept := "Nothing was filled from swissFoodId " + js.NumberString(swissFoodID) + ": the food keeps the values you passed."
	if js.Trim(str(data.Get("barcode"))) != "" {
		return "A food with a barcode is a packaged product, which keeps its label values. " + kept
	}
	if brand := str(data.Get("brand")); js.Trim(brand) != "" && !swissfoods.IsSourceName(brand) {
		return "A branded food keeps its label values. " + kept
	}
	return ""
}

type createFoodCall struct {
	data, explicit     *js.Object
	fdcID, swissFoodID float64
	droppedZeros       []any
	hash               string
}

func parseCreateFood(input any) (*createFoodCall, error) {
	args, err := parseSchema("task:create_food", input)
	if err != nil {
		return nil, err
	}
	call := &createFoodCall{explicit: js.NewObject(), fdcID: num(args.Get("fdcId")), swissFoodID: num(args.Get("swissFoodId"))}
	list, _ := args.Get("nutrients").([]any)
	for _, raw := range list {
		entry := object(raw)
		key, amount := str(entry.Get("nutrient")), num(entry.Get("amount"))
		if nutrients.IsUnreliableZero(key, amount) {
			call.droppedZeros = append(call.droppedZeros, key)
		} else {
			call.explicit.Set(key, entry.Get("amount"))
		}
	}
	fields := js.NewObject()
	args.Each(func(key string, value any) {
		switch key {
		case "nutrients", "fdcId", "swissFoodId":
			return
		}
		if value != nil && value != "" && !js.IsUndefined(value) {
			fields.Set(key, value)
		}
	})
	if call.data, err = parseSchema("foodCreateSchema", fields.Assign(call.explicit)); err != nil {
		return nil, err
	}
	hashed := call.data.Clone()
	if call.fdcID != 0 {
		hashed.Set("fdcId", call.fdcID)
	} else {
		hashed.Set("fdcId", nil)
	}
	if call.swissFoodID != 0 {
		hashed.Set("swissFoodId", call.swissFoodID)
	}
	call.hash = hashPayload(hashed)
	return call, nil
}

func storedNutrients(food *js.Object) []any {
	keys := []any{}
	for _, key := range nutrients.AllKeys {
		if !js.IsNullish(food.Get(key)) {
			keys = append(keys, key)
		}
	}
	return keys
}

// checkServingAgainstOff says once that a create_food call disagrees with the
// Open Food Facts product it names; an unchanged repeat goes through.
func checkServingAgainstOff(data *js.Object, record float64, hash string, c *toolContext) error {
	barcode := js.Trim(str(data.Get("barcode")))
	if barcode == "" {
		return nil
	}
	hint, ok := c.offHints[barcode]
	if !ok || c.warned[hash] {
		return nil
	}
	food := servingFood{servingMacros(data), num(data.Get("servingSize")), str(data.Get("servingUnit"))}
	problem := checkAgainstOff(food, hint, c.realServings, record == 0)
	if problem == "" {
		return nil
	}
	c.warned[hash] = true
	return refuse(problem)
}

// createFoodKey names the food a create_food call asks for, the same for
// repeated calls; false for invalid input.
func createFoodKey(input any) (string, bool) {
	call, err := parseCreateFood(input)
	if err != nil {
		return "", false
	}
	return call.hash, true
}

func createFoodForTask(ctx context.Context, input any, c *toolContext) (*js.Object, error) {
	call, err := parseCreateFood(input)
	if err != nil {
		return nil, err
	}
	if known := c.createdFoods[call.hash]; known != nil {
		return known, nil
	}
	if call.fdcID != 0 && call.swissFoodID != 0 {
		return nil, refuse("Pass a record from one database only: swissFoodId or fdcId, and 0 for the other.")
	}

	if barcode := str(call.data.Get("barcode")); barcode != "" {
		existing, err := foods.FindByBarcode(ctx, c.userID, barcode, nil)
		if err != nil {
			return nil, err
		}
		if existing != nil {
			return nil, refuse("A food with barcode " + barcode + ` already exists: "` + existing.Name + `" (foodId ` +
				existing.ID + "). Log that foodId instead.")
		}
	}

	swissSkipped := ""
	swissID := call.swissFoodID
	if swissID != 0 {
		if swissSkipped = swissNotApplied(call.data, swissID); swissSkipped != "" {
			swissID = 0
		}
	}
	record := call.fdcID
	if record == 0 {
		record = swissID
	}
	if err := checkServingAgainstOff(call.data, record, call.hash, c); err != nil {
		return nil, err
	}

	var fill *filledFood
	switch {
	case swissID != 0:
		fill, err = fillFromSwiss(call.data, swissID, call.explicit, c)
	case call.fdcID != 0:
		fill, err = fillFromDatabase(call.data, call.fdcID, call.explicit, c)
	}
	if err != nil {
		return nil, err
	}
	data := call.data
	source := js.NewObject()
	if fill != nil {
		data = fill.data
		source.Set("nutrientSource", fill.source)
	}
	if swissSkipped != "" {
		source.Set("swissNotApplied", swissSkipped)
	}
	if len(call.droppedZeros) > 0 {
		source.Set("droppedZeros", js.NewObject("nutrients", call.droppedZeros,
			"reason", "A 0 for a vitamin or mineral means nobody entered a value: they stay empty."))
	}

	var result *js.Object
	if c.mode == modeReview {
		foodID := auth.NewUUID()
		c.foods.Set(foodID, data)
		note := c.provisionalNote
		if note == "" {
			note = "Not saved yet: the food is created only if the user accepts the logged item. Pass this foodId to log_food."
		}
		result = js.NewObject("foodId", foodID).Assign(pick(data, foodResultFields)).
			Set("nutrientsStored", storedNutrients(data)).Assign(source).Set("note", note)
	} else {
		if result, err = storeFood(ctx, c, data, swissID, source); err != nil {
			return nil, err
		}
	}
	c.createdFoods[call.hash] = result
	return result, nil
}

func storeFood(ctx context.Context, c *toolContext, data *js.Object, swissID float64, source *js.Object) (*js.Object, error) {
	if err := withFence(ctx, c.fence, func(*db.Tx) error { return nil }); err != nil {
		return nil, err
	}
	answer, err := mcp.Invoke(ctx, c.userID, "create_food", data)
	if err != nil {
		return nil, err
	}
	created := object(answer)
	if created.Get("success") != true {
		message := "Could not create the food"
		if value := created.Get("error"); !js.IsNullish(value) {
			message, _ = js.ToString(value)
		}
		return nil, refuse(message)
	}
	foodID := str(created.Get("foodId"))
	if err := recordTaskFoods(ctx, app.DB(), c.task.id, []string{foodID}); err != nil {
		return nil, err
	}
	if swissID != 0 {
		record := int(swissID)
		if _, err := adopt.RecordMatch(ctx, foodID, &record); err != nil {
			return nil, err
		}
	}
	made := object(created.Get("food"))
	var barcode *string
	if s, ok := made.Get("barcode").(string); ok {
		barcode = &s
	}
	addOpenFoodFactsDetail(ctx, c.userID, []createdFood{{foodID, barcode}})
	stored := made
	food, err := foods.Get(ctx, c.userID, foodID)
	if err != nil {
		return nil, err
	}
	if food != nil {
		if stored, err = jsonObject(food); err != nil {
			return nil, err
		}
	}
	return js.NewObject("foodId", created.Get("foodId")).Assign(pick(stored, foodResultFields)).
		Set("nutrientsStored", storedNutrients(stored)).Assign(source), nil
}

// preparedLog is the entry a log_food call would create.
type preparedLog struct {
	// parsed is the validated entry, normalized the payload its hash is made of
	// and payload what is written.
	parsed, normalized, payload *js.Object
	name, eatenAt               string
	food, recipe, provisional   *js.Object
}

func optionalString(v any) *string {
	if s, ok := v.(string); ok {
		return &s
	}
	return nil
}

// prepareLog validates a log_food call, without writing anything.
func prepareLog(ctx context.Context, input *js.Object, c *toolContext) (*preparedLog, error) {
	mealType := ""
	if c.task.mealType != nil {
		mealType = *c.task.mealType
	} else {
		mealType = str(input.Get("mealType"))
	}
	if mealType == "" {
		return nil, refuse("mealType is required because the task has none")
	}

	log := &preparedLog{}
	foodID, recipeID := str(input.Get("foodId")), str(input.Get("recipeId"))
	if foodID != "" {
		log.provisional = object(c.foods.Get(foodID))
		log.food = log.provisional
		if log.food == nil {
			food, err := foods.Get(ctx, c.userID, foodID)
			if err != nil {
				return nil, err
			}
			if food == nil {
				return nil, refuse("Food not found")
			}
			if log.food, err = jsonObject(food); err != nil {
				return nil, err
			}
		}
	}
	if recipeID != "" {
		recipe, err := foods.GetRecipe(ctx, c.userID, recipeID)
		if err != nil {
			return nil, err
		}
		if recipe == nil {
			return nil, refuse("Recipe not found")
		}
		if log.recipe, err = jsonObject(recipe); err != nil {
			return nil, err
		}
	}

	payload := js.NewObject()
	if foodID != "" {
		payload.Set("foodId", foodID)
	}
	if recipeID != "" {
		payload.Set("recipeId", recipeID)
	}
	payload.Set("mealType", mealType).Set("servings", input.Get("servings")).Set("date", c.task.date)
	if name := str(input.Get("quickName")); name != "" {
		payload.Set("quickName", name)
	}
	for _, key := range []string{"quickCalories", "quickProtein", "quickCarbs", "quickFat", "quickFiber"} {
		if value := input.Get(key); !js.IsNullish(value) {
			payload.Set(key, value)
		}
	}
	var err error
	if log.parsed, err = parseSchema("entryCreateSchema", payload); err != nil {
		return nil, err
	}
	parsedType := str(log.parsed.Get("mealType"))
	valid, err := foods.ValidateMealType(ctx, c.userID, parsedType, nil)
	if err != nil {
		return nil, err
	}
	if !valid {
		return nil, refuse("Invalid meal type: " + parsedType)
	}

	log.normalized = payload.Clone().Set("mealType", parsedType)
	log.name = "entry"
	for _, source := range []*js.Object{log.food, log.recipe} {
		if source != nil && !js.IsNullish(source.Get("name")) {
			log.name, _ = js.ToString(source.Get("name"))
			break
		}
	}
	if quick := optionalString(input.Get("quickName")); quick != nil {
		log.name = *quick
	}
	if log.eatenAt, err = resolveEatenAt(ctx, c, parsedType, optionalString(input.Get("eatenAt"))); err != nil {
		return nil, err
	}
	log.payload = log.normalized.Clone().Set("eatenAt", log.eatenAt)
	return log, nil
}

var proposalMacros = []struct{ field, quick string }{
	{"calories", "quickCalories"}, {"protein", "quickProtein"}, {"carbs", "quickCarbs"},
	{"fat", "quickFat"}, {"fiber", "quickFiber"},
}

func proposeLog(ctx context.Context, input *js.Object, log *preparedLog, c *toolContext) (*js.Object, error) {
	per := log.food
	if per == nil {
		recipe := log.recipe
		if recipe == nil {
			recipe = js.NewObject()
		}
		per = js.NewObject()
		for _, macro := range proposalMacros {
			per.Set(macro.field, perServing(recipe.Get(macro.field), num(recipe.Get("totalServings"))))
		}
	}
	known := str(input.Get("foodId")) != "" || str(input.Get("recipeId")) != ""
	item := js.NewObject(
		"id", auth.NewUUID(),
		"name", log.name,
		"quantityDescription", orNull(input.Get("quantityDescription")),
		"foodId", orNull(input.Get("foodId")),
		"recipeId", orNull(input.Get("recipeId")),
		"servings", input.Get("servings"),
	)
	for _, macro := range proposalMacros {
		base := num(input.Get(macro.quick))
		if known {
			base = num(per.Get(macro.field))
		}
		item.Set(macro.field, js.Round(base*num(input.Get("servings"))*100)/100)
	}
	item.Set("entry", log.parsed.Clone().Set("eatenAt", log.eatenAt))
	if log.provisional != nil {
		item.Set("food", log.provisional)
	}
	err := withFence(ctx, c.fence, func(tx *db.Tx) error {
		proposal, err := loadProposal(ctx, tx, c.fence.TaskID)
		if err != nil {
			return err
		}
		proposal.Set("items", append(slices.Clone(proposalItems(proposal)), item))
		return transitionFenced(ctx, tx, c.fence, js.NewObject("proposal", proposal))
	})
	if err != nil {
		return nil, err
	}
	return js.NewObject("proposalItemId", item.Get("id")), nil
}

func logFood(ctx context.Context, input *js.Object, c *toolContext) (*js.Object, error) {
	log, err := prepareLog(ctx, input, c)
	if err != nil {
		return nil, err
	}
	if c.mode == modeReview {
		return proposeLog(ctx, input, log, c)
	}

	hash := hashPayload(log.normalized)
	occurrence := c.seen[hash]
	summary := js.NumberString(num(input.Get("servings"))) + " servings " + log.name
	if quantity := str(input.Get("quantityDescription")); quantity != "" {
		summary = log.name + " (" + quantity + ")"
	}
	var result *js.Object
	logged := false
	err = withFence(ctx, c.fence, func(tx *db.Tx) error {
		entryID, created, err := ledgerGetOrCreate(ctx, tx, c.fence, "log:"+hash+":"+js.NumberString(float64(occurrence)), summary)
		if err != nil {
			return err
		}
		result = js.NewObject("entryId", entryID)
		if !created {
			result.Set("alreadyLogged", true)
			return nil
		}
		logged = true
		_, err = foods.CreateEntry(ctx, c.userID, log.payload, nil, foods.EntryInternal{ID: entryID, Tx: tx})
		return err
	})
	if err != nil {
		return nil, err
	}
	c.seen[hash] = occurrence + 1
	if logged {
		widgets.Notify(c.userID, "")
	}
	return result, nil
}

func objects(v any) []*js.Object {
	list, _ := v.([]any)
	out := make([]*js.Object, 0, len(list))
	for _, item := range list {
		if o := object(item); o != nil {
			out = append(out, o)
		}
	}
	return out
}

func invoke(ctx context.Context, c *toolContext, name string, args *js.Object) (*js.Object, error) {
	answer, err := mcp.Invoke(ctx, c.userID, name, args)
	if err != nil {
		return nil, err
	}
	o := object(answer)
	if o == nil {
		o = js.NewObject()
	}
	return o, nil
}

func atMost(value any, fallback, limit float64) float64 {
	if !js.IsNullish(value) {
		fallback = num(value)
	}
	return min(fallback, limit)
}

func executeTool(ctx context.Context, name string, input any, c *toolContext) (any, error) {
	switch name {
	case "create_food":
		return createFoodForTask(ctx, input, c)
	case "search_foods", "list_recipes", "get_recipe", "find_food_by_barcode", "search_openfoodfacts",
		"search_nutrient_database", "search_swiss_food_database", "log_food":
	default:
		return nil, refuse("Unknown tool: " + name)
	}
	args, err := parseSchema("task:"+name, input)
	if err != nil {
		return nil, err
	}

	switch name {
	case "search_foods":
		result, err := invoke(ctx, c, name, js.NewObject("query", args.Get("query"), "limit", atMost(args.Get("limit"), 10, 20)))
		if err != nil {
			return nil, err
		}
		found := []any{}
		for _, food := range objects(result.Get("foods")) {
			found = append(found, pick(food, foodFields))
		}
		return js.NewObject("foods", found), nil

	case "list_recipes":
		query := js.NewObject()
		if q := str(args.Get("query")); q != "" {
			query.Set("query", q)
		}
		result, err := invoke(ctx, c, name, query)
		if err != nil {
			return nil, err
		}
		recipes := []any{}
		for _, recipe := range objects(result.Get("recipes")) {
			if len(recipes) == 20 {
				break
			}
			recipes = append(recipes, pick(recipe, []string{"id", "name", "totalServings", "cookedWeight"}))
		}
		return js.NewObject("recipes", recipes), nil

	case "get_recipe":
		recipe, err := invoke(ctx, c, name, js.NewObject("recipeId", args.Get("recipeId")))
		if err != nil {
			return nil, err
		}
		if message := recipe.Get("error"); !js.IsNullish(message) && message != "" {
			return js.NewObject("error", message), nil
		}
		servings := num(recipe.Get("totalServings"))
		out := pick(recipe, []string{"id", "name", "totalServings", "cookedWeight"})
		for _, macro := range proposalMacros {
			out.Set(macro.field+"PerServing", perServing(recipe.Get(macro.field), servings))
		}
		return out, nil

	case "find_food_by_barcode":
		result, err := invoke(ctx, c, name, js.NewObject("barcode", args.Get("barcode")))
		if err != nil {
			return nil, err
		}
		return barcodeResult(result, c), nil

	case "search_openfoodfacts":
		result, err := invoke(ctx, c, name, js.NewObject("query", args.Get("query"), "limit", atMost(args.Get("limit"), 5, 5)))
		if err != nil {
			return nil, err
		}
		products := []any{}
		for _, product := range objects(result.Get("products")) {
			rememberOffProduct(c, product)
			products = append(products, offProductView(product, c))
		}
		out := js.NewObject("products", products)
		if result.Get("unavailable") == true {
			out.Set("unavailable", true).Set("hint", result.Get("hint"))
		}
		return out, nil

	case "search_nutrient_database":
		records, err := fooddata.SearchFoods(c.signal, c.userID, str(args.Get("query")))
		if err != nil {
			return nil, err
		}
		found := []any{}
		for _, record := range records {
			c.nutrientRecords[record.FDCID] = true
			found = append(found, js.NewObject("fdcId", record.FDCID, "description", record.Description,
				"dataType", record.DataType, "per100g", record.Per100g, "nutrientCount", record.Nutrients.Len()))
		}
		out := js.NewObject("foods", found)
		if len(records) == 0 {
			out.Set("note", "No records. Try a shorter English name, or use another source.")
		}
		return out, nil

	case "search_swiss_food_database":
		locale := ""
		if c.locale != nil {
			locale = *c.locale
		}
		lang := swissfoods.Lang(locale)
		result, err := swissfoods.Search(ctx, str(args.Get("query")), lang,
			swissfoods.Options{UserID: c.userID, Limit: swissToolResults, Budget: swissToolBudget})
		if err != nil {
			return nil, err
		}
		found := []any{}
		for _, record := range result.Foods {
			c.swissRecords[float64(record.FoodID)] = record
			values := swissValues(record)
			count := 0
			for _, key := range nutrients.AllKeys {
				if !js.IsNullish(values.Get(key)) {
					count++
				}
			}
			found = append(found, js.NewObject("swissFoodId", record.FoodID, "name", record.Name,
				"category", record.Category, "per100g", swissMacros(record), "nutrientCount", count))
		}
		out := js.NewObject("foods", found, "source", swissfoods.SourceNames[lang])
		switch {
		case result.Unavailable:
			out.Set("unavailable", true).Set("hint", "The Swiss Food Composition Database did not answer in full, so records may be missing. This is not an empty result: search again later or use another source.")
		case len(result.Foods) == 0:
			out.Set("note", "No records. Try a shorter or more general name, or use another source.")
		}
		return out, nil
	}
	return logFood(ctx, args, c)
}

func truncate(value string) string {
	if js.Len(value) > toolResultMaxChars {
		return js.Slice(value, 0, toolResultMaxChars)
	}
	return value
}

func failure(message string, details ...any) toolResult {
	o := js.NewObject("error", message)
	o.Assign(js.NewObject(details...))
	return toolResult{content: truncate(string(js.Stringify(o))), isError: true}
}

func issuePath(issue *js.Object) string {
	path, _ := issue.Get("path").([]any)
	parts := make([]string, len(path))
	for i, segment := range path {
		if !js.IsNullish(segment) {
			if n, ok := segment.(int); ok {
				segment = float64(n)
			}
			parts[i], _ = js.ToString(segment)
		}
	}
	return strings.Join(parts, ".")
}

// toolErrorResult is what the model sees for an error that is its to fix (bad
// input, a refused value, a missing food). Anything else is returned.
func toolErrorResult(err error, signal context.Context) (toolResult, error) {
	if errors.Is(err, claude.ErrLeaseLost) {
		return toolResult{}, err
	}
	if signal.Err() != nil {
		return toolResult{}, claude.ErrAborted
	}
	var input *toolInputError
	var user *mcp.UserError
	var database *fooddata.DatabaseError
	var refused *api.Error
	var invalid *zod.Error
	switch {
	case errors.As(err, &input):
		return failure(input.message, input.details...), nil
	case errors.As(err, &user):
		return failure(user.Message), nil
	case errors.As(err, &database):
		return failure(database.Message), nil
	case errors.As(err, &refused):
		if refused.Status < 500 {
			return failure(refused.Message), nil
		}
	case errors.As(err, &invalid):
		issues := make([]any, len(invalid.Issues))
		for i, issue := range invalid.Issues {
			issues[i] = js.NewObject("path", issuePath(issue), "message", issue.Get("message"))
		}
		body := js.Stringify(js.NewObject("error", "validation_failed", "issues", issues))
		return toolResult{content: truncate(string(body)), isError: true}, nil
	}
	return toolResult{}, err
}

// runSharedTool runs the read tools, create_food and log_food.
func runSharedTool(ctx context.Context, name string, input any, c *toolContext) (toolResult, error) {
	out, err := executeTool(ctx, name, input, c)
	if err != nil {
		return toolErrorResult(err, c.signal)
	}
	return toolResult{content: truncate(string(js.Stringify(out)))}, nil
}

func runTaskTool(ctx context.Context, name string, input any, c *toolContext) (toolResult, error) {
	if !isTerminalTool(name) {
		return runSharedTool(ctx, name, input, c)
	}
	o := &outcome{fence: c.fence, userID: c.userID, taskID: c.task.id, locale: c.locale}
	args, err := parseSchema("task:"+name, input)
	if err == nil {
		if name == "complete_ai_task" {
			_, err = o.completeByModel(ctx, c.mode, str(args.Get("resultSummary")))
		} else {
			_, err = o.dismissByModel(ctx, str(args.Get("reason")))
		}
	}
	if err != nil {
		return toolErrorResult(err, c.signal)
	}
	return toolResult{content: `{"success":true}`, done: true}, nil
}
