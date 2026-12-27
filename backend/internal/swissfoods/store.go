package swissfoods

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The cache is shared by all users and lives in Postgres.

type storedSearch struct {
	hits      []Hit
	dbVersion *string
	fetchedAt time.Time
}

func getSearch(ctx context.Context, query, lang string) (*storedSearch, error) {
	rows, err := db.All[db.SwissFoodSearchesRow](ctx, app.DB(), db.F("select * from swiss_food_searches ?", db.Where(
		db.F("query = ?", query), db.F("lang = ?", lang))))
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	found := &storedSearch{hits: []Hit{}, dbVersion: rows[0].DbVersion, fetchedAt: rows[0].FetchedAt}
	list, _ := rows[0].Results.([]any)
	for _, entry := range list {
		o, ok := entry.(*js.Object)
		if !ok {
			continue
		}
		hit := Hit{}
		hit.FoodID, _ = field(o, "foodId").(float64)
		hit.DBID, _ = field(o, "dbid").(float64)
		hit.Name, _ = field(o, "name").(string)
		if category, ok := field(o, "category").(string); ok {
			hit.Category = &category
		}
		hit.Generic, _ = field(o, "generic").(bool)
		found.hits = append(found.hits, hit)
	}
	return found, nil
}

func putSearch(ctx context.Context, query, lang string, hits []Hit, dbVersion *string) error {
	results := js.Stringify(hits)
	parsed, err := js.Parse(results)
	if err != nil {
		return err
	}
	row := js.NewObject("query", query, "lang", lang, "results", parsed, "dbVersion", dbVersion,
		"fetchedAt", js.FromMillis(float64(now())))
	set := js.NewObject("results", parsed, "dbVersion", dbVersion, "fetchedAt", row.Get("fetchedAt"))
	_, err = db.Exec(ctx, app.DB(), db.InsertInto(db.SwissFoodSearches, row).Append(
		db.F("on conflict (query, lang) do update set ?", db.UpdateSet(db.SwissFoodSearches, set))))
	return err
}

func getFoods(ctx context.Context, ids []float64) ([]db.SwissFoodsRow, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	return db.All[db.SwissFoodsRow](ctx, app.DB(),
		db.F("select * from swiss_foods ?", db.Where(db.In(db.Raw("food_id"), ids))))
}

func putFood(ctx context.Context, food *db.SwissFoodsRow) error {
	row := js.NewObject("foodId", food.FoodID, "lang", food.Lang, "dbid", food.Dbid, "name", food.Name,
		"category", food.Category, "generic", food.Generic, "nutrients", food.Nutrients,
		"dbVersion", food.DbVersion, "fetchedAt", food.FetchedAt)
	set := row.Clone()
	set.Delete("foodId")
	set.Delete("lang")
	_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.SwissFoods, row).Append(
		db.F("on conflict (food_id, lang) do update set ?", db.UpdateSet(db.SwissFoods, set))))
	return err
}

// Cleanup drops cached searches past their 30 days: what people typed is not
// kept longer.
func Cleanup(ctx context.Context) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from swiss_food_searches where fetched_at < ?",
		js.FromMillis(float64(now()-cacheTTL))))
	return err
}
