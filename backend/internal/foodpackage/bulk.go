package foodpackage

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

type skippedFood struct {
	Index  int    `json:"index"`
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

type importedFoods struct {
	Foods   []foods.Food  `json:"foods"`
	Created int           `json:"created"`
	Skipped []skippedFood `json:"skipped"`
}

// identity is what makes two foods the same one: name, brand and serving.
func identity(name, brand string, size float64, unit string) string {
	return js.ToLower(js.Trim(name)) + "\x00" + js.ToLower(js.Trim(brand)) + "\x00" + js.NumberString(size) + "\x00" + unit
}

// importFoods creates many foods at once, all or nothing, skipping what the user
// already has by identity or by barcode.
func importFoods(ctx context.Context, userID string, rows []any) (*importedFoods, error) {
	type row struct {
		Name        string  `db:"name"`
		Brand       *string `db:"brand"`
		ServingSize float64 `db:"serving_size"`
		ServingUnit string  `db:"serving_unit"`
	}
	existing, err := db.All[row](ctx, app.DB(), db.F(
		"select name, brand, serving_size, serving_unit from foods where user_id = ? and kind = ?", userID, "food"))
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, food := range existing {
		seen[identity(food.Name, deref(food.Brand), food.ServingSize, food.ServingUnit)] = true
	}
	taken, err := db.All[string](ctx, app.DB(), db.F("select barcode from foods where user_id = ? and barcode is not null", userID))
	if err != nil {
		return nil, err
	}
	barcodes := map[string]bool{}
	for _, barcode := range taken {
		barcodes[barcode] = true
	}

	out := &importedFoods{Foods: []foods.Food{}, Skipped: []skippedFood{}}
	var inserts []*js.Object
	for index, item := range rows {
		data, _ := item.(*js.Object)
		name, _ := data.Get("name").(string)
		brand, _ := data.Get("brand").(string)
		size, _ := data.Get("servingSize").(float64)
		unit, _ := data.Get("servingUnit").(string)
		key := identity(name, brand, size, unit)
		if seen[key] {
			out.Skipped = append(out.Skipped, skippedFood{index, name, "duplicate"})
			continue
		}
		barcode, _ := data.Get("barcode").(string)
		barcode = js.Trim(barcode)
		if barcode != "" && barcodes[barcode] {
			out.Skipped = append(out.Skipped, skippedFood{index, name, "duplicate_barcode"})
			continue
		}
		seen[key] = true
		if barcode != "" {
			barcodes[barcode] = true
		}
		inserts = append(inserts, foods.ToInsert(userID, data))
	}
	if len(inserts) == 0 {
		return out, nil
	}

	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		ids, err := db.All[string](ctx, tx, db.F("? returning id", db.InsertInto(db.Foods, inserts...)))
		if err != nil {
			return err
		}
		out.Foods, err = db.All[foods.Food](ctx, tx, db.F("select ? from foods where foods.user_id = ? and ?",
			foods.Columns(), userID, db.In(db.Raw("foods.id"), ids)))
		return err
	})
	if err != nil {
		return nil, err
	}
	for i := range out.Foods {
		out.Foods[i] = nutrition.Round(out.Foods[i])
	}
	out.Created = len(out.Foods)
	return out, nil
}
