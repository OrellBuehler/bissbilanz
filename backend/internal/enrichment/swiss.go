package enrichment

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods/adopt"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
)

// userSwissLang is the language the user's foods are named in: their app
// language.
func userSwissLang(ctx context.Context, userID string) (string, error) {
	locale, err := db.One[*string](ctx, app.DB(), db.F("select locale from users where users.id = ?", userID))
	if err != nil || locale == nil || *locale == nil {
		return swissfoods.Lang(""), err
	}
	return swissfoods.Lang(**locale), nil
}

// Records loaded per food: the best name matches, enough for the tie rule.
const maxRecords = 4

func (v *versioned) matchFood() adopt.MatchFood {
	return adopt.MatchFood{Name: v.Name, Brand: v.Brand, Barcode: v.Barcode, ServingSize: v.ServingSize,
		ServingUnit: v.ServingUnit, Calories: v.Calories, Protein: v.Protein, Carbs: v.Carbs, Fat: v.Fat}
}

// enrichFromSwiss fills the extended nutrients a generic food lacks, only from
// a confident match and without moving the food's edit clock. The status is
// "updated", "unchanged", "not_found", "unavailable", "skipped" or "gone".
// Nothing is recorded while the database cannot be reached.
func enrichFromSwiss(ctx context.Context, userID, foodID, lang string) (string, error) {
	food, err := readVersioned(ctx, userID, foodID)
	if err != nil {
		return "", err
	}
	if food == nil {
		return "gone", nil
	}
	record := func(swissFoodID *int, status string) (string, error) {
		_, err := adopt.RecordMatch(ctx, foodID, swissFoodID)
		return status, err
	}
	if !adopt.IsCandidate(food.matchFood()) {
		return record(nil, "not_found")
	}
	// The run's lookups have a budget of their own, apart from the user's
	// searches.
	options := swissfoods.Options{UserID: "enrich:" + userID, Budget: swissfoods.NoBudget}
	found, err := swissfoods.Hits(ctx, food.Name, lang, options)
	if err != nil {
		return "", err
	}
	if found.Unavailable {
		return "unavailable", nil
	}
	wanted := adopt.NameCandidates(food.Name, found.Hits)
	loaded, err := swissfoods.Records(ctx, wanted[:min(len(wanted), maxRecords)], lang, options)
	if err != nil {
		return "", err
	}
	if loaded.Unavailable {
		return "unavailable", nil
	}

	current := food
	for attempt := range maxWriteAttempts {
		if attempt > 0 {
			next, err := readVersioned(ctx, userID, foodID)
			if err != nil {
				return "", err
			}
			if next == nil {
				return "gone", nil
			}
			if next.Name != food.Name {
				return "skipped", nil
			}
			current = next
		}
		match := adopt.PickMatch(current.matchFood(), loaded.Foods)
		if match == nil {
			return record(nil, "not_found")
		}
		stored, err := current.value()
		if err != nil {
			return "", err
		}
		scale, _ := adopt.ServingScale(current.ServingSize, current.ServingUnit)
		patch := adopt.MergeNutrients(stored, match, scale)
		if patch.Len() == 0 {
			return record(&match.FoodID, "unchanged")
		}
		updated, err := foods.Update(ctx, userID, foodID, patch, nil, foods.ServerWrite{
			Where: db.F("foods.server_modified_at = ?::timestamptz", current.Version), KeepUpdatedAt: true})
		if err != nil {
			return "", err
		}
		if updated != nil {
			return record(&match.FoodID, "updated")
		}
	}
	return "skipped", nil
}
