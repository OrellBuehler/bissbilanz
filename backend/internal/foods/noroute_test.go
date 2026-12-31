package foods_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// database is a migrated database of its own, as internal/db's tests make one.
func database(t *testing.T) *db.DB {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	open := func(u string) *db.DB {
		c := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
		c.URL = u
		d, err := db.Open(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
		return d
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	root := open(admin)
	if err := root.Ping(ctx); err != nil {
		t.Skipf("no PostgreSQL: %v", err)
	}
	name := fmt.Sprintf("godb_foods_%d_%d", os.Getpid(), time.Now().UnixNano())
	if _, err := db.Exec(ctx, root, db.Raw("create database "+name)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(context.Background(), root, db.Raw("drop database "+name+" with (force)")); err != nil {
			t.Error(err)
		}
	})
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	d := open(u.String())
	if err := d.Migrate(context.Background(), "../../../drizzle"); err != nil {
		t.Fatal(err)
	}
	return d
}

// canonical is v as plain JSON values, rows that have no order sorted by id.
func canonical(t *testing.T, v any) any {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	if rows, ok := out.([]any); ok && len(rows) > 0 {
		if first, ok := rows[0].(map[string]any); ok && first["id"] != nil {
			slices.SortFunc(rows, func(a, b any) int {
				return strings.Compare(a.(map[string]any)["id"].(string), b.(map[string]any)["id"].(string))
			})
		}
	}
	return out
}

// The functions no route calls yet, against tools/vectors/foods-db.ts.
func TestWithoutRoutes(t *testing.T) {
	d := database(t)
	app.Start(nil, d)
	ctx := context.Background()
	fixture, err := os.ReadFile("testdata/noroute.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, d, db.Raw(string(fixture))); err != nil {
		t.Fatal(err)
	}
	recorded, err := os.ReadFile("testdata/noroute.json")
	if err != nil {
		t.Fatal(err)
	}
	var want map[string]any
	if err := json.Unmarshal(recorded, &want); err != nil {
		t.Fatal(err)
	}

	const me = "00000000-0000-4000-8000-000000000001"
	id := func(n int) string { return fmt.Sprintf("20000000-0000-4000-8000-00000000000%d", n) }
	dough, mash, theirs := id(1), id(2), id(3)

	check := func(name string, got any, err error) {
		t.Helper()
		if err != nil {
			got = map[string]any{"error": err.Error()}
		}
		expected, known := want[name]
		if !known {
			t.Fatalf("%s: not recorded", name)
		}
		if a, b := canonical(t, got), canonical(t, expected); !reflect.DeepEqual(a, b) {
			t.Errorf("%s:\n got %v\nwant %v", name, a, b)
		}
	}

	for _, c := range []struct {
		name, from, to string
		eaten          bool
	}{
		{"range", "2026-03-01", "2026-03-03", false},
		{"eaten", "2026-03-01", "2026-03-03", true},
		{"noRange", "2026-04-01", "2026-03-01", false},
	} {
		rows, err := foods.ListByDateRange(ctx, me, c.from, c.to, c.eaten)
		check(c.name, rows, err)
	}
	names, err := foods.RecipeIngredientNames(ctx, me, []string{mash, dough, theirs})
	check("names", names, err)
	names, err = foods.RecipeIngredientNames(ctx, me, nil)
	check("noNames", names, err)

	n := func(v float64) *float64 { return &v }
	for name, includes := range map[string][]foods.IncludedRecipe{
		"servings": {{RecipeID: dough, Servings: n(2)}},
		"grams":    {{RecipeID: dough, Grams: n(250)}},
		"both":     {{RecipeID: dough, Servings: n(1), Grams: n(70)}},
		"two":      {{RecipeID: mash, Servings: n(0.001)}, {RecipeID: dough, Servings: n(1)}},
		"nothing":  {},
		"noAmount": {{RecipeID: dough}},
		"zero":     {{RecipeID: dough, Grams: n(0)}},
		"noWeight": {{RecipeID: mash, Grams: n(10)}},
		"foreign":  {{RecipeID: theirs, Servings: n(1)}},
	} {
		got, err := foods.ExpandIncludedRecipes(ctx, me, includes)
		check(name, got, err)
	}

	imports, err := os.ReadFile("testdata/noroute-import.json")
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := js.Parse(imports)
	if err != nil {
		t.Fatal(err)
	}
	// In the file's order: each import sees what the ones before it left.
	parsed.(*js.Object).Each(func(name string, list any) {
		rows := []*js.Object{}
		for _, raw := range list.([]any) {
			row, invalid := zod.ParseInto[*js.Object]("foodCreateSchema", raw)
			if invalid != nil {
				t.Fatal(invalid)
			}
			rows = append(rows, row)
		}
		outcome, err := foods.ImportFoods(ctx, "00000000-0000-4000-8000-000000000003", rows)
		if err != nil {
			check(name, map[string]any{"error": true}, nil)
			return
		}
		slices.SortStableFunc(outcome.Foods, func(a, b foods.Food) int { return intl.LocaleCompare(a.Name, b.Name) })
		got := canonical(t, outcome).(map[string]any)
		for _, food := range got["foods"].([]any) {
			for _, key := range []string{"id", "userId", "createdAt", "updatedAt", "serverModifiedAt"} {
				delete(food.(map[string]any), key)
			}
		}
		check(name, got, nil)
	})

	const minted = "40000000-0000-4000-8000-0000000000aa"
	for _, c := range []struct {
		name, user string
		servings   float64
	}{
		{"minted", me, 1},
		{"retried", me, 2},
		{"taken", "00000000-0000-4000-8000-000000000002", 3},
	} {
		row, err := foods.CreateEntry(ctx, c.user, js.NewObject(
			"quickCalories", 1.0, "mealType", "lunch", "servings", c.servings,
			"date", "2026-05-01", "eatenAt", "2026-05-01T10:00:00Z",
		), nil, foods.EntryInternal{ID: minted})
		var got any
		if err == nil {
			got = map[string]any{"id": row.ID, "servings": row.Servings}
		}
		check(c.name, got, err)
	}
}
