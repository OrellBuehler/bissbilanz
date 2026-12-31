package foods

import (
	"context"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
)

// LabelsExpr is foodLabelsExpr, for a statement whose table is named foods.
func LabelsExpr() db.Frag {
	return db.Raw(`COALESCE((SELECT array_agg(fl.label ORDER BY fl.label) FROM food_labels fl WHERE fl.food_id = "foods"."id"), '{}')`)
}

// RecipeLabelsExpr is recipeLabelsExpr, for a statement whose table is named
// recipes.
func RecipeLabelsExpr() db.Frag {
	return db.Raw(`COALESCE((SELECT array_agg(rl.label ORDER BY rl.label) FROM recipe_labels rl WHERE rl.recipe_id = "recipes"."id"), '{}')`)
}

// LabelSubject is what labels hang on: foods and recipes share the write rules.
type LabelSubject struct {
	table       *db.Table
	fk, rowKey  string
	owner       *db.Table
	notFoundMsg string
}

var (
	FoodSubject   = LabelSubject{db.FoodLabels, "food_id", "foodId", db.Foods, "Food not found"}
	RecipeSubject = LabelSubject{db.RecipeLabels, "recipe_id", "recipeId", db.Recipes, "Recipe not found"}
)

// OwnedSubjectIDs is which of the ids name a row of the user's.
func OwnedSubjectIDs(ctx context.Context, q db.Q, s LabelSubject, userID string, ids []string) (map[string]bool, error) {
	owned := map[string]bool{}
	if len(ids) == 0 {
		return owned, nil
	}
	rows, err := db.All[string](ctx, q, db.F("select id from ? where user_id = ? and ?",
		db.Raw(s.owner.Name), userID, db.In(db.Raw("id"), ids)))
	for _, id := range rows {
		owned[id] = true
	}
	return owned, err
}

// transaction is db.transaction on a handle or an open transaction.
func transaction(ctx context.Context, q db.Q, fn func(tx *db.Tx) error) error {
	if tx, ok := q.(*db.Tx); ok {
		return tx.Tx(ctx, fn)
	}
	return q.(*db.DB).Tx(ctx, fn)
}

const (
	ModeReplace = "replace"
	ModeExtend  = "extend"
)

type LabelOutcome struct {
	Labels  []string `json:"labels"`
	Dropped []string `json:"dropped"`
}

// WriteLabels stores a source's labels of a row the caller owns. mode "" is
// replace, which swaps out this source's rows, or every row for the user.
func WriteLabels(ctx context.Context, q db.Q, s LabelSubject, userID, id string, normalized []string, source string, confidence *float64, mode string) (LabelOutcome, error) {
	var out LabelOutcome
	table := db.Raw(s.table.Name)
	err := transaction(ctx, q, func(tx *db.Tx) error {
		if mode == "" || mode == ModeReplace {
			var only db.Frag
			if source != "user" {
				only = db.F("source = ?", source)
			}
			if _, err := db.Exec(ctx, tx, db.F("delete from ? ?", table,
				db.Where(db.F("user_id = ?", userID), db.F("? = ?", db.Raw(s.fk), id), only))); err != nil {
				return err
			}
		}
		rows, err := db.All[string](ctx, tx, db.F("select label from ? where ? = ?", table, db.Raw(s.fk), id))
		if err != nil {
			return err
		}
		existing := []string{}
		for _, label := range rows {
			if !slices.Contains(existing, label) {
				existing = append(existing, label)
			}
		}
		fresh := []string{}
		for _, label := range normalized {
			if !slices.Contains(existing, label) {
				fresh = append(fresh, label)
			}
		}
		room := min(len(fresh), max(0, labels.MaxPerFood-len(existing)))
		inserted, dropped := fresh[:room], fresh[room:]
		// A row another source holds wins, except that a user write promotes it.
		values := slices.Clone(inserted)
		if source == "user" {
			for _, label := range normalized {
				if slices.Contains(existing, label) {
					values = append(values, label)
				}
			}
		}
		if len(values) > 0 {
			insert := make([]*js.Object, len(values))
			for i, label := range values {
				insert[i] = js.NewObject(s.rowKey, id, "userId", userID, "label", label, "source", source, "confidence", confidence)
			}
			// Spelled as Drizzle writes it: a failure's text reaches the client.
			target := db.Raw(`on conflict ("` + s.fk + `","label")`)
			conflict := db.F("? do nothing", target)
			if source == "user" {
				conflict = db.F("? do update set ?", target,
					db.UpdateSet(s.table, js.NewObject("source", "user", "confidence", confidence, "updatedAt", now())))
			}
			stmt := db.InsertInto(s.table, insert...).Append(conflict)
			if _, err := db.Exec(ctx, tx, stmt); err != nil {
				return queryFailed(stmt, err)
			}
		}
		out.Labels = append(existing, inserted...)
		slices.SortFunc(out.Labels, js.Compare)
		out.Dropped = dropped
		return nil
	})
	return out, err
}

// stampOwner moves the row's last-write-wins clock, as a user's label edit is
// an edit of the food. It reports false when a newer edit already landed.
func stampOwner(ctx context.Context, s LabelSubject, userID, id string, editedAt *time.Time) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("update ? set ? where ?", db.Raw(s.owner.Name),
		db.UpdateSet(s.owner, js.NewObject("updatedAt", lww.Stamp(editedAt))),
		db.And(db.F("id = ?", id), db.F("user_id = ?", userID), lww.Guard("updated_at", editedAt))))
	return n > 0, err
}

// SeedCatalogLabels adds the labels a product's categories give and returns the
// ones added, in their order. A food whose labels the user edited keeps them.
func SeedCatalogLabels(ctx context.Context, q db.Q, userID, foodID string, categoriesTags []string) ([]string, error) {
	seeds := openfoodfacts.LabelsFromCategoriesTags(categoriesTags)
	if len(seeds) == 0 {
		return []string{}, nil
	}
	owned, err := db.One[string](ctx, q, db.F("select id from food_labels where food_id = ? and source = ? limit 1", foodID, "user"))
	if err != nil || owned != nil {
		return []string{}, err
	}
	before, err := db.All[string](ctx, q, db.F("select label from food_labels where food_id = ?", foodID))
	if err != nil {
		return nil, err
	}
	after, err := WriteLabels(ctx, q, FoodSubject, userID, foodID, seeds, "catalog", nil, ModeExtend)
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, label := range seeds {
		if !slices.Contains(before, label) && slices.Contains(after.Labels, label) {
			out = append(out, label)
		}
	}
	return out, nil
}

type LabelRow struct {
	Label      string     `json:"label" db:"label"`
	Source     string     `json:"source" db:"source"`
	Confidence *float64   `json:"confidence" db:"confidence"`
	CreatedAt  *time.Time `json:"createdAt" db:"created_at"`
}

// SubjectLabels is getSubjectLabels, by getFoodLabels and getRecipeLabels too.
func SubjectLabels(ctx context.Context, s LabelSubject, userID, id string) ([]LabelRow, error) {
	return db.All[LabelRow](ctx, app.DB(), db.F(
		"select label, source, confidence, created_at from ? where user_id = ? and ? = ? order by label",
		db.Raw(s.table.Name), userID, db.Raw(s.fk), id))
}

type LabelOptions struct {
	Confidence *float64
	Mode       string
	// ClientEditedAt guards a user write by last write wins.
	ClientEditedAt *time.Time
}

const (
	LabelsOK       = "ok"
	LabelsNotFound = "not_found"
	LabelsConflict = "conflict"
)

type SetResult struct {
	Status string
	LabelOutcome
}

// SetLabels is setSubjectLabels, by setFoodLabels and setRecipeLabels too.
func SetLabels(ctx context.Context, s LabelSubject, userID, id string, raw []string, source string, o LabelOptions) (SetResult, error) {
	owned, err := OwnedSubjectIDs(ctx, app.DB(), s, userID, []string{id})
	if err != nil {
		return SetResult{}, err
	}
	if !owned[id] {
		return SetResult{Status: LabelsNotFound}, nil
	}
	if source == "user" {
		won, err := stampOwner(ctx, s, userID, id, o.ClientEditedAt)
		if err != nil {
			return SetResult{}, err
		}
		if !won {
			return SetResult{Status: LabelsConflict}, nil
		}
	}
	outcome, err := WriteLabels(ctx, app.DB(), s, userID, id, labels.NormalizeAll(raw), source, o.Confidence, o.Mode)
	return SetResult{Status: LabelsOK, LabelOutcome: outcome}, err
}

type LabelItem struct {
	ID     string
	Labels []string
}

type BatchLabelResult struct {
	ID      string
	OK      bool
	Labels  []string
	Dropped []string
	Error   string
}

// Object is the result under the subject's id key.
func (r BatchLabelResult) Object(s LabelSubject) *js.Object {
	o := js.NewObject(s.rowKey, r.ID, "ok", r.OK)
	if !r.OK {
		return o.Set("error", r.Error)
	}
	o.Set("labels", r.Labels)
	if len(r.Dropped) > 0 {
		o.Set("dropped", r.Dropped)
	}
	return o
}

// SetLabelsBatch is setSubjectLabelsBatch: one result per item, so an unknown
// id does not fail a whole sweep. The options' edit time is not used.
func SetLabelsBatch(ctx context.Context, s LabelSubject, userID string, items []LabelItem, source string, o LabelOptions) ([]BatchLabelResult, error) {
	ids := make([]string, len(items))
	for i, item := range items {
		ids[i] = item.ID
	}
	owned, err := OwnedSubjectIDs(ctx, app.DB(), s, userID, ids)
	if err != nil {
		return nil, err
	}
	results := make([]BatchLabelResult, len(items))
	for i, item := range items {
		if !owned[item.ID] {
			results[i] = BatchLabelResult{ID: item.ID, Error: s.notFoundMsg}
			continue
		}
		var outcome LabelOutcome
		var err error
		if source == "user" {
			_, err = stampOwner(ctx, s, userID, item.ID, nil)
		}
		// Per item and not one transaction, so a bad row keeps the others.
		if err == nil {
			outcome, err = WriteLabels(ctx, app.DB(), s, userID, item.ID, labels.NormalizeAll(item.Labels), source, o.Confidence, o.Mode)
		}
		if err != nil {
			results[i] = BatchLabelResult{ID: item.ID, Error: db.ClientText(err)}
			continue
		}
		results[i] = BatchLabelResult{ID: item.ID, OK: true, Labels: outcome.Labels, Dropped: outcome.Dropped}
	}
	return results, nil
}

type LabelStat struct {
	Label       string `json:"label" db:"label"`
	Count       int    `json:"count" db:"count"`
	FoodCount   int    `json:"foodCount"`
	RecipeCount int    `json:"recipeCount"`
}

// ListLabelStats is listLabelStats: the user's vocabulary with how many foods
// and recipes carry each label. kind "" counts both.
func ListLabelStats(ctx context.Context, userID, kind string) ([]LabelStat, error) {
	type row struct {
		Label string `db:"label"`
		Count int    `db:"count"`
	}
	of := db.F("from food_labels where food_labels.user_id = ?", userID)
	if kind != "" {
		of = db.F(`from food_labels inner join foods on foods.id = food_labels.food_id
			where food_labels.user_id = ? and foods.kind = ?`, userID, kind)
	}
	foodRows, err := db.All[row](ctx, app.DB(), db.F("select food_labels.label, count(*) as count ? group by food_labels.label", of))
	if err != nil {
		return nil, err
	}
	var recipeRows []row
	if kind != "supplement" {
		recipeRows, err = db.All[row](ctx, app.DB(), db.F(
			"select label, count(*) as count from recipe_labels where user_id = ? group by label", userID))
		if err != nil {
			return nil, err
		}
	}
	out := []LabelStat{}
	at := map[string]int{}
	for _, r := range foodRows {
		at[r.Label] = len(out)
		out = append(out, LabelStat{Label: r.Label, Count: r.Count, FoodCount: r.Count})
	}
	for _, r := range recipeRows {
		if i, ok := at[r.Label]; ok {
			out[i].Count += r.Count
			out[i].RecipeCount = r.Count
		} else {
			out = append(out, LabelStat{Label: r.Label, Count: r.Count, RecipeCount: r.Count})
		}
	}
	slices.SortStableFunc(out, func(a, b LabelStat) int {
		if a.Count != b.Count {
			return b.Count - a.Count
		}
		return intl.LocaleCompare(a.Label, b.Label)
	})
	return out, nil
}
