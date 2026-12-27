// Package enrichment is $lib/server/food-enrichment: filling what the user's
// foods lack from Open Food Facts and the Swiss Food Composition Database, one
// food at a time or all of them in a background job.
package enrichment

import (
	"context"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
)

const (
	offRecheck   = "interval '30 days'"
	swissRecheck = "interval '30 days'"
)

// offDue is a barcode food that lacks Open Food Facts quality data and was not
// looked up lately.
func offDue() db.Frag {
	return db.Raw(`(foods.barcode ~ '\S' and (foods.nutri_score is null or foods.nova_group is null or coalesce(foods.ingredients_text, '') !~ '\S') and (foods.off_checked_at is null or foods.off_checked_at < now() - ` + offRecheck + `))`)
}

func swissBrand() db.Frag {
	return db.In(db.Raw("btrim(foods.brand)"), []string{swissfoods.SourceNames["en"], swissfoods.SourceNames["de"]})
}

// missingColumns holds for a food without one of the nutrients Swiss records
// carry.
var missingColumns = func() string {
	columns := map[string]string{}
	for _, n := range nutrients.All {
		columns[n.Key] = n.DBColumn
	}
	parts := make([]string, len(swissfoods.ExtendedKeys))
	for i, key := range swissfoods.ExtendedKeys {
		parts[i] = "foods." + columns[key] + " is null"
	}
	return "(" + strings.Join(parts, " or ") + ")"
}()

// swissDue mirrors adopt.IsCandidate for a food that lacks a nutrient. One
// compared without a match is compared again after 30 days; one that took
// values from a record, or carries the database as its brand, only once.
func swissDue() db.Frag {
	return db.F(`(coalesce(foods.barcode, '') !~ '\S' and (coalesce(foods.brand, '') !~ '\S' or ?) and foods.serving_unit in ('g', 'kg', 'oz', 'lb') and foods.serving_size > 0 and ? and not exists (select 1 from swiss_food_matches where swiss_food_matches.food_id = foods.id and (swiss_food_matches.swiss_food_id is not null or ? or swiss_food_matches.checked_at > now() - `+swissRecheck+`)))`,
		swissBrand(), db.Raw(missingColumns), swissBrand())
}

func candidate(userID string) db.Frag {
	return db.F("foods.user_id = ? and foods.kind = ? and (? or ?)", userID, "food", offDue(), swissDue())
}

// Counts are the foods a run would look at.
type Counts struct {
	Candidates float64 `json:"candidates"`
	// Due for Open Food Facts: foods with a barcode.
	BarcodeCandidates float64 `json:"barcodeCandidates"`
	// Due for the Swiss database: generic foods without a barcode.
	SwissCandidates float64 `json:"swissCandidates"`
}

func countCandidates(ctx context.Context, userID string) (Counts, error) {
	row, err := db.One[struct {
		Total   int `db:"total"`
		Barcode int `db:"barcode"`
		Swiss   int `db:"swiss"`
	}](ctx, app.DB(), db.F(`select count(*) as total, count(*) filter (where ?) as barcode, count(*) filter (where ?) as swiss
		from foods where ?`, offDue(), swissDue(), candidate(userID)))
	if err != nil || row == nil {
		return Counts{}, err
	}
	return Counts{float64(row.Total), float64(row.Barcode), float64(row.Swiss)}, nil
}

// due is a food a run has to look at, with the lookups it is due for.
type due struct {
	ID      string  `db:"id"`
	Barcode *string `db:"barcode"`
	Off     bool    `db:"off"`
	Swiss   bool    `db:"swiss"`
}

func nextCandidates(ctx context.Context, userID string, after *string, limit int) ([]due, error) {
	var past db.Frag
	if after != nil && *after != "" {
		past = db.F("foods.id > ?", *after)
	}
	return db.All[due](ctx, app.DB(), db.F(`select foods.id, foods.barcode, coalesce(?, false) as off, coalesce(?, false) as swiss
		from foods ? order by foods.id limit ?`, offDue(), swissDue(), db.Where(candidate(userID), past), limit))
}
