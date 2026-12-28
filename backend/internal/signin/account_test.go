package signin_test

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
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
	name := fmt.Sprintf("godb_signin_%d_%d", os.Getpid(), time.Now().UnixNano())
	exec(t, root, "create database "+name)
	t.Cleanup(func() { exec(t, root, "drop database "+name+" with (force)") })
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

func exec(t *testing.T, d *db.DB, statement string) {
	t.Helper()
	if _, err := db.Exec(context.Background(), d, db.Raw(statement)); err != nil {
		t.Fatal(err)
	}
}

// owned counts, table by table, the rows that carry a user id.
func owned(t *testing.T, d *db.DB, userID string) map[string]int {
	t.Helper()
	tables, err := db.All[string](context.Background(), d, db.Raw(
		"select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'"))
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]int{}
	for _, table := range append(tables, "recipe_ingredients", "supplement_ingredients") {
		where := db.F("user_id = ?", userID)
		switch table {
		case "recipe_ingredients":
			where = db.F("recipe_id in (select id from recipes where user_id = ?)", userID)
		case "supplement_ingredients":
			where = db.F("supplement_id in (select id from supplements where user_id = ?)", userID)
		}
		n, err := db.All[int](context.Background(), d, db.F("select count(*)::int from "+table+" where ?", where))
		if err != nil {
			t.Fatal(err)
		}
		if n[0] > 0 {
			out[table] = n[0]
		}
	}
	return out
}

// seed gives the user rows in the tables whose order of deletion matters, and
// an upload.
func seed(t *testing.T, d *db.DB, n, filename string) string {
	t.Helper()
	id := func(kind string) string { return "00000000-0000-4000-8000-0000000000" + kind + n }
	user := id("a")
	for _, statement := range []string{
		"insert into users (id) values ('" + user + "')",
		"insert into foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber) values ('" + id("b") + "', '" + user + "', 'f', 100, 'g', 1, 1, 1, 1, 1)",
		"insert into recipes (id, user_id, name, total_servings) values ('" + id("c") + "', '" + user + "', 'r', 1)",
		"insert into recipe_ingredients (recipe_id, food_id, quantity, serving_unit, sort_order) values ('" + id("c") + "', '" + id("b") + "', 1, 'g', 0)",
		"insert into supplements (id, user_id, name, schedule_type) values ('" + id("d") + "', '" + user + "', 's', 'daily')",
		"insert into supplement_ingredients (supplement_id, food_id) values ('" + id("d") + "', '" + id("b") + "')",
		"insert into food_entries (user_id, date, meal_type, servings, food_id) values ('" + user + "', '2025-03-04', 'Lunch', 1, '" + id("b") + "')",
		"insert into food_entries (user_id, date, meal_type, servings, recipe_id) values ('" + user + "', '2026-01-02', 'Lunch', 1, '" + id("c") + "')",
		"insert into sleep_entries (user_id, entry_date, duration_minutes, quality, logged_at) values ('" + user + "', '2024-12-31', 1, 1, now())",
		"insert into weight_entries (user_id, weight_kg, entry_date, logged_at) values ('" + user + "', 70, '2025-06-01', now())",
		"insert into day_properties (user_id, date) values ('" + user + "', '2027-02-03')",
		"insert into uploads (filename, user_id) values ('" + filename + "', '" + user + "')",
	} {
		exec(t, d, statement)
	}
	return user
}

func TestAccountDataRangeAndDeleteAccount(t *testing.T) {
	d := database(t)
	uploads := t.TempDir()
	app.Start(&config.Config{UploadDir: uploads}, d)
	ctx := context.Background()

	// The second name is none of ours, so its file stays.
	mine, strange, theirs := "aaaa-1.webp", "keep.webp", "bbbb-2.webp"
	for _, name := range []string{mine, strange, theirs} {
		if err := os.WriteFile(filepath.Join(uploads, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	user, other := seed(t, d, "1", mine), seed(t, d, "2", theirs)
	exec(t, d, "insert into uploads (filename, user_id) values ('"+strange+"', '"+user+"'), ('gone-3.webp', '"+user+"')")
	exec(t, d, "update food_entries set date = '2030-01-01' where user_id = '"+other+"'")

	bounds, err := signin.AccountDataRange(ctx, user)
	if err != nil {
		t.Fatal(err)
	}
	if bounds.Earliest == nil || bounds.Latest == nil || *bounds.Earliest != "2024-12-31" || *bounds.Latest != "2027-02-03" {
		t.Errorf("range %v %v", bounds.Earliest, bounds.Latest)
	}
	if empty, err := signin.AccountDataRange(ctx, "00000000-0000-4000-8000-000000000099"); err != nil || empty.Earliest != nil || empty.Latest != nil {
		t.Errorf("range of nobody %v %v", empty, err)
	}

	before := owned(t, d, other)
	if err := signin.DeleteAccount(ctx, user); err != nil {
		t.Fatal(err)
	}
	if left := owned(t, d, user); len(left) > 0 {
		t.Errorf("rows left: %v", left)
	}
	if after := owned(t, d, other); fmt.Sprint(after) != fmt.Sprint(before) {
		t.Errorf("rows of the other user: %v, were %v", after, before)
	}
	files, err := os.ReadDir(uploads)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range files {
		names = append(names, f.Name())
	}
	slices.Sort(names)
	if strings.Join(names, " ") != theirs+" "+strange {
		t.Errorf("files left: %v", names)
	}
}
