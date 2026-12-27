// Package catalog is $lib/server/catalog: the access-controlled datasets of
// packaged foods a user can search and copy from.
package catalog

import (
	"context"
	"errors"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// AllowedImageURL is allowedImageUrl: the URL if a client's content security
// policy lets it load, otherwise nil.
func AllowedImageURL(imageURL *string) *string {
	if imageURL == nil || *imageURL == "" {
		return nil
	}
	// Our own uploads are same-origin.
	if strings.HasPrefix(*imageURL, "/uploads/") {
		return imageURL
	}
	u, ok := weburl.Parse(*imageURL)
	if !ok || u.Protocol() != "https:" {
		return nil
	}
	if u.Hostname != "images.openfoodfacts.org" && u.Hostname != "images.openfoodfacts.net" {
		return nil
	}
	return imageURL
}

// Result is a food of a dataset the user may see.
type Result struct {
	db.CatalogFoodsRow
	DatasetKey string `json:"datasetKey" db:"datasetKey"`
	Source     string `json:"source" db:"source"`
}

// visible selects from the datasets the user has access to.
func visible(userID string, columns, where, tail db.Frag) db.Frag {
	return db.F(`select ? from catalog_foods
		inner join catalog_datasets on catalog_datasets.id = catalog_foods.dataset_id
		inner join catalog_access on catalog_access.dataset_id = catalog_datasets.id and catalog_access.user_id = ?
		where ?`, columns, userID, where).Append(tail)
}

func withDataset() db.Frag {
	return db.F(`?, catalog_datasets.key as "datasetKey", catalog_datasets.source as source`,
		db.CatalogFoods.Columns("catalog_foods"))
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// Search is catalogSearch.
func Search(ctx context.Context, userID, query string, limit float64) ([]Result, error) {
	q := likeEscaper.Replace(js.Trim(query))
	if q == "" {
		return []Result{}, nil
	}
	rows, err := db.All[Result](ctx, app.DB(), visible(userID, withDataset(),
		db.F("catalog_foods.name ilike ?", "%"+q+"%"),
		db.F("order by catalog_datasets.priority asc, catalog_foods.name asc limit ?", limit)))
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].ImageURL = AllowedImageURL(rows[i].ImageURL)
	}
	return rows, nil
}

// ByBarcode is catalogByBarcode, nil when no visible dataset has the code.
func ByBarcode(ctx context.Context, userID, barcode string) (*Result, error) {
	row, err := db.One[Result](ctx, app.DB(), visible(userID, withDataset(),
		db.F("catalog_foods.barcode = ?", barcode),
		db.F("order by catalog_datasets.priority asc limit ?", 1)))
	if row != nil {
		row.ImageURL = AllowedImageURL(row.ImageURL)
	}
	return row, err
}

// Instantiate is instantiateCatalogFood: a copy of the catalog food among the
// user's own, nil when the user may not see it.
func Instantiate(ctx context.Context, userID, catalogFoodID string) (*foods.Food, error) {
	cf, err := db.One[db.CatalogFoodsRow](ctx, app.DB(), visible(userID, db.CatalogFoods.Columns("catalog_foods"),
		db.F("catalog_foods.id = ?", catalogFoodID), db.F("limit ?", 1)))
	if err != nil || cf == nil {
		return nil, err
	}
	// The copy lands on a user's row, so its picture passes the same check.
	cf.ImageURL = AllowedImageURL(cf.ImageURL)
	stored, err := js.Parse(js.Stringify(cf))
	if err != nil {
		return nil, err
	}
	row, _ := stored.(*js.Object)
	payload := js.NewObject()
	for _, key := range []string{"name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs",
		"fat", "fiber", "barcode", "nutriScore", "novaGroup", "additives", "ingredientsText", "imageUrl"} {
		payload.Set(key, row.Get(key))
	}
	food, err := foods.Create(ctx, userID, payload.Assign(nutrients.Pick(row)), nil, nil)
	// A row the food schema refuses answers 500 here, not 400.
	var invalid *zod.Error
	if errors.As(err, &invalid) {
		return nil, errors.New(invalid.Error())
	}
	return food, err
}
