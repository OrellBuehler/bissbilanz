// Package foods is the user's foods, recipes and diary: what they are, what
// they are labelled, what was eaten and what is a favorite.
package foods

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Food is a food with its labels, FoodWithLabels.
type Food struct {
	db.FoodsRow
	Labels []string `json:"labels" db:"labels"`
}

// Columns is foodColumnsWithLabels, for a statement whose table is named foods.
func Columns() db.Frag {
	return db.F("?, ? as labels", db.Foods.Columns("foods"), LabelsExpr())
}

// parse is schema.safeParse for a schema of an object.
func parse(schema string, payload any) (*js.Object, error) {
	data, invalid := zod.ParseInto[*js.Object](schema, payload)
	if invalid != nil {
		return nil, invalid
	}
	return data, nil
}

// orNil is value ?? null.
func orNil(data *js.Object, key string) any {
	if v := data.Get(key); !js.IsUndefined(v) {
		return v
	}
	return nil
}

func or(v, fallback any) any {
	if v == nil {
		return fallback
	}
	return v
}

func stringsOf(v any) []string {
	items, _ := v.([]any)
	out := make([]string, 0, len(items))
	for _, item := range items {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

// ToInsert is toFoodInsert: the row of a parsed foodCreateSchema value.
func ToInsert(userID string, data *js.Object) *js.Object {
	barcode := orNil(data, "barcode")
	if barcode == "" {
		barcode = nil
	}
	return js.NewObject(
		"userId", userID,
		"name", data.Get("name"),
		"brand", orNil(data, "brand"),
		"servingSize", data.Get("servingSize"),
		"servingUnit", data.Get("servingUnit"),
		"calories", data.Get("calories"),
		"protein", data.Get("protein"),
		"carbs", data.Get("carbs"),
		"fat", data.Get("fat"),
		"fiber", data.Get("fiber"),
		"barcode", barcode,
		"isFavorite", or(orNil(data, "isFavorite"), false),
		"rating", orNil(data, "rating"),
		"ratingNote", orNil(data, "ratingNote"),
		"nutriScore", orNil(data, "nutriScore"),
		"novaGroup", orNil(data, "novaGroup"),
		"additives", orNil(data, "additives"),
		"ingredientsText", orNil(data, "ingredientsText"),
		"imageUrl", orNil(data, "imageUrl"),
	).Assign(nutrients.Pick(data))
}

// Get is getFood, nil for a food the user does not have.
func Get(ctx context.Context, userID, id string) (*Food, error) {
	food, err := db.One[Food](ctx, app.DB(), db.F("select ? from foods where id = ? and user_id = ?", Columns(), id, userID))
	if food != nil {
		*food = nutrition.Round(*food)
	}
	return food, err
}

// ListIDs is listFoodIds: every regular food, for clients to notice deletions.
func ListIDs(ctx context.Context, userID string) ([]string, error) {
	return db.All[string](ctx, app.DB(), db.F("select id from foods where user_id = ? and kind = ? order by id", userID, "food"))
}

const (
	deltaDefaultLimit   = 100
	fuzzyMinQueryLength = 4
)

// ListOptions narrow List. A nil Limit is no limit.
type ListOptions struct {
	Query              string
	Limit              *float64
	Offset             float64
	IncludeSupplements bool
	MinLabels          *float64
	Unlabeled          bool
	// After and ModifiedSince switch to delta mode.
	After         *Cursor
	ModifiedSince string
}

type ListResult struct {
	Items []Food
	Total int
	// NextCursor is set in delta mode only; nil there ends the pages.
	NextCursor *string
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// searchPattern is the query as typed and as an ilike pattern, both "" without one.
func searchPattern(raw string) (query, pattern string) {
	query = js.Trim(raw)
	if query == "" {
		return "", ""
	}
	return query, "%" + likeEscaper.Replace(query) + "%"
}

// selection is the condition of listFoods and what follows it outside delta mode.
func selection(userID string, o ListOptions) (where, rest db.Frag) {
	query, pattern := searchPattern(o.Query)
	var match, nameMatch, brandMatch, labelMatch, kind, count db.Frag
	if pattern != "" {
		nameMatch = db.F("foods.name ilike ?", pattern)
		brandMatch = db.F("foods.brand ilike ?", pattern)
		var fuzzy db.Frag
		if label := labels.Normalize(query); label != "" {
			labelMatch = db.F("exists (select 1 from food_labels where food_labels.food_id = foods.id and food_labels.label = ?)", label)
		}
		if js.Len(query) >= fuzzyMinQueryLength {
			fuzzy = db.F("foods.name % ?", query)
		}
		match = db.Or(nameMatch, labelMatch, brandMatch, fuzzy)
	}
	if !o.IncludeSupplements {
		kind = db.F("foods.kind = ?", "food")
	}
	minLabels := o.MinLabels
	if minLabels == nil && o.Unlabeled {
		one := 1.0
		minLabels = &one
	}
	if minLabels != nil {
		count = db.F("(SELECT count(*) FROM food_labels fl WHERE fl.food_id = foods.id) < ?", *minLabels)
	}
	where = db.And(db.F("foods.user_id = ?", userID), match, kind, count)

	order := db.Raw("order by foods.name, foods.id")
	if pattern != "" {
		byLabel := labelMatch
		if byLabel.Empty() {
			byLabel = db.Raw("false")
		}
		order = db.F(`order by CASE
			WHEN ? THEN 0
			WHEN ? THEN 1
			WHEN ? THEN 2
			ELSE 3 END, similarity(foods.name, ?) desc, foods.name, foods.id`, nameMatch, byLabel, brandMatch, query)
	}
	var limit, offset db.Frag
	if o.Limit != nil {
		limit = db.F("limit ?", *o.Limit)
	}
	if o.Offset != 0 {
		offset = db.F("offset ?", o.Offset)
	}
	return where, db.Frag{}.Append(order, limit, offset)
}

// List is listFoods.
func List(ctx context.Context, userID string, o ListOptions) (ListResult, error) {
	where, rest := selection(userID, o)
	if o.After != nil || o.ModifiedSince != "" {
		return listDelta(ctx, where, o)
	}
	items, err := db.All[Food](ctx, app.DB(), db.F("select ? from foods where ?", Columns(), where).Append(rest))
	if err != nil {
		return ListResult{}, err
	}
	total, err := countRows(ctx, app.DB(), db.F("select count(*) from foods where ?", where))
	if err != nil {
		return ListResult{}, err
	}
	return ListResult{Items: nutrition.Round(items), Total: total}, nil
}

// ListJSON is what the API answers with List: { foods, total }. It holds one food
// at a time, because the apps ask for all of them at once. Not for delta mode.
func ListJSON(ctx context.Context, userID string, o ListOptions) ([]byte, error) {
	where, rest := selection(userID, o)
	total, err := countRows(ctx, app.DB(), db.F("select count(*) from foods where ?", where))
	if err != nil {
		return nil, err
	}
	expected := max(total-int(o.Offset), 0)
	if o.Limit != nil {
		expected = min(expected, int(*o.Limit))
	}
	b := []byte(`{"foods":[`)
	start, done := len(b), 0
	err = db.Each(ctx, app.DB(), db.F("select ? from foods where ?", Columns(), where).Append(rest), func(food *Food) {
		if done > 0 {
			b = append(b, ',')
		}
		b = js.AppendJSON(js.Reserve(b, start, done, max(done, expected)), nutrition.Round(food))
		done++
	})
	if err != nil {
		return nil, err
	}
	return append(js.AppendJSON(append(b, `],"total":`...), total), '}'), nil
}

func countRows(ctx context.Context, q db.Q, f db.Frag) (int, error) {
	n, err := db.One[int](ctx, q, f)
	if err != nil || n == nil {
		return 0, err
	}
	return *n, nil
}

// listDelta pages the foods in the order they were last written, keyed on
// server_modified_at, and reads one row past the page to know of another.
func listDelta(ctx context.Context, where db.Frag, o ListOptions) (ListResult, error) {
	limit := float64(deltaDefaultLimit)
	if o.Limit != nil {
		limit = *o.Limit
	}
	var keyset, since db.Frag
	if o.After != nil {
		keyset = db.F("(foods.server_modified_at, foods.id) > (?::timestamptz, ?::uuid)", o.After.Timestamp, o.After.ID)
	}
	if o.ModifiedSince != "" {
		since = db.F("foods.server_modified_at > ?::timestamptz", o.ModifiedSince)
	}
	type row struct {
		Food
		CursorTimestamp string `db:"cursorTimestamp"`
	}
	rows, err := db.All[row](ctx, app.DB(), db.F(`
		select ?, to_char(foods.server_modified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "cursorTimestamp"
		from foods ? order by foods.server_modified_at, foods.id limit ?`,
		Columns(), db.Where(where, keyset, since), limit+1))
	if err != nil {
		return ListResult{}, err
	}
	page := rows[:min(len(rows), int(limit))]
	out := ListResult{Items: make([]Food, len(page)), Total: len(page)}
	for i, r := range page {
		out.Items[i] = r.Food
	}
	if float64(len(rows)) > limit && len(page) > 0 {
		last := page[len(page)-1]
		next := EncodeCursor(Cursor{Timestamp: last.CursorTimestamp, ID: last.ID})
		out.NextCursor = &next
	}
	out.Items = nutrition.Round(out.Items)
	return out, nil
}

// isDuplicateBarcode is isDuplicateBarcodeError. The failed statement always
// names the barcode column, so any failure with "unique constraint" among its
// values counts as well.
func isDuplicateBarcode(err error) bool {
	var failed *failedQuery
	if errors.As(err, &failed) {
		if msg := failed.Error(); strings.Contains(msg, "unique constraint") && strings.Contains(msg, "barcode") {
			return true
		}
	}
	return db.IsUnique(err, "barcode")
}

// barcodeConflict is handleBarcodeConflict: a duplicate barcode names the food
// that has it, any other error stays.
func barcodeConflict(ctx context.Context, err error, userID string, barcode any, q db.Q) error {
	code, _ := barcode.(string)
	if !isDuplicateBarcode(err) || code == "" {
		return err
	}
	existing, lookup := FindByBarcode(ctx, userID, code, q)
	if lookup != nil {
		report.Error(ctx, lookup, report.Warning)
	}
	name := "unknown"
	if existing != nil {
		name = existing.Name
	}
	return api.Fail(409, "A food with barcode "+code+` already exists: "`+name+`"`)
}

// Create is createFood. q is a transaction of the caller's, or nil.
func Create(ctx context.Context, userID string, payload any, q db.Q, editedAt *time.Time) (*Food, error) {
	data, err := parse("foodCreateSchema", payload)
	if err != nil {
		return nil, err
	}
	on := q
	if on == nil {
		on = app.DB()
	}
	food, err := create(ctx, on, userID, data, editedAt)
	if err != nil {
		return nil, barcodeConflict(ctx, err, userID, data.Get("barcode"), q)
	}
	return food, nil
}

func create(ctx context.Context, q db.Q, userID string, data *js.Object, editedAt *time.Time) (*Food, error) {
	row := ToInsert(userID, data).Set("updatedAt", lww.Stamp(editedAt))
	insert := db.InsertInto(db.Foods, row).Append(db.Foods.Returning())
	created, err := db.One[db.FoodsRow](ctx, q, insert)
	if err != nil {
		return nil, queryFailed(insert, err)
	}
	if created == nil {
		return nil, errors.New("Failed to create food")
	}
	food := Food{FoodsRow: *created, Labels: []string{}}
	// A new food has no labels beyond what its categories seed.
	if tags := stringsOf(data.Get("categoriesTags")); len(tags) > 0 {
		if food.Labels, err = SeedCatalogLabels(ctx, q, userID, created.ID, tags); err != nil {
			return nil, err
		}
	}
	food = nutrition.Round(food)
	return &food, nil
}

// ToUpdate is toFoodUpdate: the columns a parsed foodUpdateSchema value sets.
func ToUpdate(data *js.Object) *js.Object {
	update := data.Clone()
	// Input only: derived into food_labels, never a column of foods.
	update.Delete("categoriesTags")
	if barcode, ok := data.Lookup("barcode"); ok && !js.IsUndefined(barcode) {
		if barcode == "" {
			barcode = nil
		}
		update.Set("barcode", barcode)
	}
	return update
}

// ServerWrite is what the server's own writes change about an update.
type ServerWrite struct {
	OffCheckedAt  *time.Time
	Where         db.Frag
	KeepUpdatedAt bool
	Tx            db.Q
}

// Update is updateFood. It returns nil when no row matched, or when a newer
// edit is stored.
func Update(ctx context.Context, userID, id string, payload any, editedAt *time.Time, server ServerWrite) (*Food, error) {
	data, err := parse("foodUpdateSchema", payload)
	if err != nil {
		return nil, err
	}
	food, err := update(ctx, userID, id, data, editedAt, server)
	if err != nil {
		return nil, barcodeConflict(ctx, err, userID, data.Get("barcode"), nil)
	}
	return food, nil
}

func update(ctx context.Context, userID, id string, data *js.Object, editedAt *time.Time, server ServerWrite) (*Food, error) {
	q := server.Tx
	if q == nil {
		q = app.DB()
	}
	var previous *string
	if _, ok := data.Lookup("imageUrl"); ok {
		row, err := db.One[*string](ctx, q, db.F("select image_url from foods where id = ? and user_id = ?", id, userID))
		if err != nil {
			return nil, err
		}
		if row != nil {
			previous = *row
		}
	}
	set := ToUpdate(data)
	if server.OffCheckedAt != nil {
		set.Set("offCheckedAt", *server.OffCheckedAt)
	} else if barcode, ok := set.Lookup("barcode"); ok {
		set.Set("offCheckedAt", db.F("CASE WHEN foods.barcode IS NOT DISTINCT FROM ? THEN foods.off_checked_at END", barcode))
	}
	if !server.KeepUpdatedAt {
		set.Set("updatedAt", lww.Stamp(editedAt))
	}
	stmt := db.F("update foods set ? where ? returning ?", db.UpdateSet(db.Foods, set),
		db.And(db.F("foods.id = ?", id), db.F("foods.user_id = ?", userID), lww.Guard("foods.updated_at", editedAt), server.Where),
		Columns())
	updated, err := db.One[Food](ctx, q, stmt)
	if err != nil {
		return nil, queryFailed(stmt, err)
	}
	if updated == nil {
		return nil, nil
	}
	// Only once the write landed, and only when the image really changed.
	if previous != nil && *previous != "" && (updated.ImageURL == nil || *previous != *updated.ImageURL) {
		unlinkUpload(ctx, previous, userID)
	}
	if tags := stringsOf(data.Get("categoriesTags")); len(tags) > 0 {
		seeded, err := SeedCatalogLabels(ctx, q, userID, id, tags)
		if err != nil {
			return nil, err
		}
		all := append(slices.Clone(updated.Labels), seeded...)
		slices.SortFunc(all, js.Compare)
		updated.Labels = slices.Compact(all)
	}
	food := nutrition.Round(*updated)
	return &food, nil
}

// Ref names a food or recipe.
type Ref struct {
	ID   string `json:"id" db:"id"`
	Name string `json:"name" db:"name"`
}

// FindLastIngredientRecipes is the recipes this food is the only ingredient of.
// Deleting it would leave them empty.
func FindLastIngredientRecipes(ctx context.Context, q db.Q, userID, foodID string) ([]Ref, error) {
	return db.All[Ref](ctx, q, db.F(`
		select distinct recipes.id, recipes.name from recipes
		inner join recipe_ingredients on recipe_ingredients.recipe_id = recipes.id
		where recipes.user_id = ? and recipe_ingredients.food_id = ? and not exists (
			select 1 from recipe_ingredients other_ingredients
			where other_ingredients.recipe_id = recipes.id and other_ingredients.food_id <> ?)
		order by recipes.name`, userID, foodID, foodID))
}

// DeleteResult says what kept a food or recipe from being deleted.
type DeleteResult struct {
	Blocked    bool
	EntryCount int
	// The rest is set for foods only.
	IngredientCount, RecipeCount, SupplementIngredientCount *int
	LastIngredientRecipes                                   []Ref
}

// Delete is deleteFood.
func Delete(ctx context.Context, userID, id string, force bool) (DeleteResult, error) {
	var result DeleteResult
	var image *string
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		entries, err := countRows(ctx, tx, db.F("select count(*) from food_entries where food_id = ? and user_id = ?", id, userID))
		if err != nil {
			return err
		}
		ingredients, err := db.One[struct {
			Count       int `db:"count"`
			RecipeCount int `db:"recipe_count"`
		}](ctx, tx, db.F(`
			select count(*) as count, count(distinct recipe_ingredients.recipe_id) as recipe_count from recipe_ingredients
			inner join recipes on recipes.id = recipe_ingredients.recipe_id
			where recipe_ingredients.food_id = ? and recipes.user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		supplements, err := countRows(ctx, tx, db.F(`
			select count(*) from supplement_ingredients
			inner join supplements on supplements.id = supplement_ingredients.supplement_id
			where supplement_ingredients.food_id = ? and supplements.user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		last, err := FindLastIngredientRecipes(ctx, tx, userID, id)
		if err != nil {
			return err
		}
		blocked := DeleteResult{Blocked: true, EntryCount: entries,
			IngredientCount: &ingredients.Count, RecipeCount: &ingredients.RecipeCount}
		if len(last) > 0 {
			blocked.LastIngredientRecipes = last
		}
		switch {
		// A supplement ingredient restricts the delete in the database, so
		// force cannot override it.
		case supplements > 0:
			blocked.SupplementIngredientCount = &supplements
			result = blocked
			return nil
		// Nor the last ingredient of a recipe, which must not end up empty.
		case len(last) > 0, (entries > 0 || ingredients.Count > 0) && !force:
			result = blocked
			return nil
		}
		if entries > 0 {
			if _, err := db.Exec(ctx, tx, db.F("delete from food_entries where food_id = ? and user_id = ?", id, userID)); err != nil {
				return err
			}
		}
		// Spelled as Drizzle writes it: a batch delete sends a failure's text.
		stmt := db.F(`delete from "foods" where ("foods"."id" = ? and "foods"."user_id" = ?) returning "image_url"`, id, userID)
		deleted, err := db.One[*string](ctx, tx, stmt)
		if err != nil {
			return queryFailed(stmt, err)
		}
		if deleted != nil {
			image = *deleted
		}
		return nil
	})
	if err != nil {
		return DeleteResult{}, err
	}
	// After the commit, so a rolled back delete never destroys the file.
	if !result.Blocked {
		unlinkUpload(ctx, image, userID)
	}
	return result, nil
}

// FindByBarcode is findFoodByBarcode, its labels unrounded as stored.
func FindByBarcode(ctx context.Context, userID, barcode string, q db.Q) (*Food, error) {
	if q == nil {
		q = app.DB()
	}
	return db.One[Food](ctx, q, db.F("select ? from foods where user_id = ? and barcode = ?", Columns(), userID, barcode))
}

// RecentFood is a food with how it was last logged.
type RecentFood struct {
	db.FoodsRow
	LastServings float64    `json:"lastServings" db:"lastServings"`
	LastUsedAt   *time.Time `json:"lastUsedAt" db:"lastUsedAt"`
	LogCount     int        `json:"logCount" db:"logCount"`
}

// ListRecent is listRecentFoods, one row per food by its latest entry. A
// negative limit is none, as Drizzle leaves it out.
func ListRecent(ctx context.Context, userID string, limit float64) ([]RecentFood, error) {
	var bound db.Frag
	if limit >= 0 {
		bound = db.F("limit ?", limit)
	}
	rows, err := db.All[RecentFood](ctx, app.DB(), db.F(`
		select ?, recent.servings as "lastServings", recent.created_at as "lastUsedAt", (
			SELECT count(*)::int FROM food_entries fe
			WHERE fe.food_id = foods.id AND fe.user_id = foods.user_id
		) as "logCount"
		from foods inner join (
			select distinct on (food_entries.food_id) food_id, created_at, servings from food_entries
			where food_entries.user_id = ? and food_entries.food_id is not null
			order by food_entries.food_id, food_entries.created_at desc
		) recent on foods.id = recent.food_id
		where foods.user_id = ? and foods.kind = ?
		order by recent.created_at desc`, db.Foods.Columns("foods"), userID, userID, "food").Append(bound))
	if err != nil {
		return nil, err
	}
	return nutrition.Round(rows), nil
}

type BrandStat struct {
	Brand string `json:"brand" db:"brand"`
	Count int    `json:"count" db:"count"`
}

// ListBrands is listFoodBrands: spellings that differ in case or outer space
// are one brand, shown in the most common one.
func ListBrands(ctx context.Context, userID string) ([]BrandStat, error) {
	return db.All[BrandStat](ctx, app.DB(), db.F(`
		select mode() WITHIN GROUP (ORDER BY btrim(foods.brand)) as brand, count(*) as count from foods
		where foods.user_id = ? and foods.kind = ? and foods.brand is not null and btrim(foods.brand) <> ''
		group by lower(btrim(foods.brand))
		order by count(*) desc, lower(btrim(foods.brand))`, userID, "food"))
}

// now is new Date().
func now() time.Time { return clock.Now() }
