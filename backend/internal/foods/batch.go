package foods

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
)

// BatchInput is a parsed foodBatchSchema value.
type BatchInput struct {
	IDs     []string `json:"ids"`
	Action  string   `json:"action"`
	Payload *struct {
		Labels []string `json:"labels"`
		Force  *bool    `json:"force"`
	} `json:"payload"`
}

// BatchAction is batchFoodAction of food-bulk.ts: one action on many foods,
// answered per id as { id, ok, error?, entryCount? }.
func BatchAction(ctx context.Context, userID string, input BatchInput) ([]*js.Object, error) {
	ids := []string{}
	for _, id := range input.IDs {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	rows, err := db.All[string](ctx, app.DB(), db.F("select id from foods where user_id = ? and kind = ? and ?",
		userID, "food", db.In(db.Raw("id"), ids)))
	if err != nil {
		return nil, err
	}
	// Ids are compared as sent, so one in capitals is not found.
	results := []*js.Object{}
	targets := []string{}
	for _, id := range ids {
		if slices.Contains(rows, id) {
			targets = append(targets, id)
		} else {
			results = append(results, js.NewObject("id", id, "ok", false, "error", "Food not found"))
		}
	}
	if len(targets) == 0 {
		return results, nil
	}
	force, list := false, []string{}
	if p := input.Payload; p != nil {
		force = p.Force != nil && *p.Force
		list = p.Labels
	}
	owned := db.And(db.F("user_id = ?", userID), db.In(db.Raw("id"), targets))

	switch input.Action {
	case "delete":
		for _, id := range targets {
			result, err := Delete(ctx, userID, id, force)
			switch {
			case err != nil:
				results = append(results, js.NewObject("id", id, "ok", false, "error", db.ClientText(err)))
			case !result.Blocked:
				results = append(results, js.NewObject("id", id, "ok", true))
			// Force cannot override this, so it must not offer the retry.
			case len(result.LastIngredientRecipes) > 0:
				results = append(results, js.NewObject("id", id, "ok", false, "error", "last_ingredient"))
			default:
				results = append(results, js.NewObject("id", id, "ok", false, "error", "has_entries", "entryCount", result.EntryCount))
			}
		}
	case "favorite", "unfavorite":
		set := db.UpdateSet(db.Foods, js.NewObject("isFavorite", input.Action == "favorite", "updatedAt", now()))
		if _, err := db.Exec(ctx, app.DB(), db.F("update foods set ? where ?", set, owned)); err != nil {
			return nil, err
		}
		for _, id := range targets {
			results = append(results, js.NewObject("id", id, "ok", true))
		}
	default:
		items := make([]LabelItem, len(targets))
		for i, id := range targets {
			items[i] = LabelItem{ID: id, Labels: list}
		}
		if input.Action == "remove_labels" {
			removing := labels.NormalizeAll(list)
			current, err := db.All[struct {
				ID     string   `db:"id"`
				Labels []string `db:"labels"`
			}](ctx, app.DB(), db.F("select id, ? as labels from foods where ?", LabelsExpr(), owned))
			if err != nil {
				return nil, err
			}
			for i := range items {
				items[i].Labels = []string{}
				for _, row := range current {
					if row.ID != items[i].ID {
						continue
					}
					for _, label := range row.Labels {
						if !slices.Contains(removing, label) {
							items[i].Labels = append(items[i].Labels, label)
						}
					}
				}
			}
		}
		// A user write replaces every source, so set and remove really remove.
		mode := ModeReplace
		if input.Action == "add_labels" {
			mode = ModeExtend
		}
		written, err := SetLabelsBatch(ctx, FoodSubject, userID, items, "user", LabelOptions{Mode: mode})
		if err != nil {
			return nil, err
		}
		for _, r := range written {
			o := js.NewObject("id", r.ID, "ok", r.OK)
			if r.Error != "" {
				o.Set("error", r.Error)
			}
			results = append(results, o)
		}
	}
	return results, nil
}
