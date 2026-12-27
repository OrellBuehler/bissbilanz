package enrichment

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
)

const maxWriteAttempts = 3

// Outcome is what enriching a food came to: Status is "updated", "unchanged" or
// "not_found" with the food, "skipped", "gone", or "unavailable" or "invalid"
// with the lookup that says why.
type Outcome struct {
	Status string
	Food   *foods.Food
	Lookup openfoodfacts.Lookup
}

// lookupBarcode is lookupBarcode: a code that is none is not asked for.
func lookupBarcode(ctx context.Context, barcode string) openfoodfacts.Lookup {
	normalized := js.Trim(barcode)
	if !nutrition.IsValidBarcode(normalized) {
		return openfoodfacts.Lookup{Status: "not_found"}
	}
	return openfoodfacts.LookupProduct(ctx, normalized)
}

// versioned is a food with the version a write is made against.
type versioned struct {
	foods.Food
	Version string `db:"version" json:"-"`
}

func readVersioned(ctx context.Context, userID, foodID string) (*versioned, error) {
	return db.One[versioned](ctx, app.DB(), db.F(`select ?, foods.server_modified_at::text as version from foods
		where foods.id = ? and foods.user_id = ?`, foods.Columns(), foodID, userID))
}

// value is the food as the JSON value the merges read.
func (v *versioned) value() (*js.Object, error) {
	parsed, err := js.Parse(js.Stringify(v.FoodsRow))
	if err != nil {
		return nil, err
	}
	o, _ := parsed.(*js.Object)
	return o, nil
}

func stampOffChecked(ctx context.Context, userID, foodID string, guard db.Frag) (*foods.Food, error) {
	food, err := db.One[foods.Food](ctx, app.DB(), db.F("update foods set ? where ? returning ?",
		db.UpdateSet(db.Foods, js.NewObject("offCheckedAt", now())),
		db.And(db.F("foods.id = ?", foodID), db.F("foods.user_id = ?", userID), guard), foods.Columns()))
	if food != nil {
		*food = nutrition.Round(*food)
	}
	return food, err
}

// applyLookup writes what a lookup that got a definite answer says about a
// food, against the version it read.
func applyLookup(ctx context.Context, userID, foodID, barcode string, lookup openfoodfacts.Lookup) (Outcome, error) {
	if lookup.Status == "not_found" {
		food, err := stampOffChecked(ctx, userID, foodID, db.F("foods.barcode = ?", barcode))
		if err != nil {
			return Outcome{}, err
		}
		if food != nil {
			return Outcome{Status: "not_found", Food: food}, nil
		}
		current, err := readVersioned(ctx, userID, foodID)
		if err != nil {
			return Outcome{}, err
		}
		if current != nil {
			return Outcome{Status: "skipped"}, nil
		}
		return Outcome{Status: "gone"}, nil
	}

	product := lookup.Product
	tags := make([]any, len(product.CategoriesTags))
	for i, tag := range product.CategoriesTags {
		tags[i] = tag
	}
	seeded := false
	for range maxWriteAttempts {
		current, err := readVersioned(ctx, userID, foodID)
		if err != nil {
			return Outcome{}, err
		}
		if current == nil {
			return Outcome{Status: "gone"}, nil
		}
		if current.Barcode == nil || *current.Barcode != barcode {
			return Outcome{Status: "skipped"}, nil
		}
		unchanged := db.F("foods.server_modified_at = ?::timestamptz", current.Version)
		stored, err := current.value()
		if err != nil {
			return Outcome{}, err
		}
		patch := mergeProduct(stored, product)

		if patch.Len() > 0 {
			if len(tags) > 0 {
				patch.Set("categoriesTags", tags)
			}
			checked := now()
			updated, err := foods.Update(ctx, userID, foodID, patch, nil,
				foods.ServerWrite{OffCheckedAt: &checked, Where: unchanged, KeepUpdatedAt: true})
			if err != nil {
				return Outcome{}, err
			}
			if updated != nil {
				return Outcome{Status: "updated", Food: updated}, nil
			}
			continue
		}

		if len(tags) > 0 {
			labels, err := foods.SeedCatalogLabels(ctx, app.DB(), userID, foodID, product.CategoriesTags)
			if err != nil {
				return Outcome{}, err
			}
			seeded = seeded || len(labels) > 0
		}
		food, err := stampOffChecked(ctx, userID, foodID, unchanged)
		if err != nil {
			return Outcome{}, err
		}
		if food != nil {
			status := "unchanged"
			if seeded {
				status = "updated"
			}
			return Outcome{Status: status, Food: food}, nil
		}
	}
	return Outcome{Status: "skipped"}, nil
}

// EnrichFood is enrichFood: one lookup of a food's barcode, applied.
func EnrichFood(ctx context.Context, userID, foodID, barcode string) (Outcome, error) {
	lookup := lookupBarcode(ctx, barcode)
	if lookup.Status == "unavailable" || lookup.Status == "invalid" {
		return Outcome{Status: lookup.Status, Lookup: lookup}, nil
	}
	return applyLookup(ctx, userID, foodID, barcode, lookup)
}
