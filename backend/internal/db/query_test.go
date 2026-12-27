package db_test

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestFragments(t *testing.T) {
	cases := []struct {
		f    db.Frag
		want string
	}{
		{db.F("a = ? and b ?? ? in (?)", 1, "x", db.List([]int{2, 3})), "a = $1 and b ? $2 in ($3, $4)"},
		{db.F("? where ?", db.Raw("select"), db.F("x = ?", 1)), "select where x = $1"},
		{db.And(db.Frag{}, db.F("a = ?", 1)), "a = $1"},
		{db.And(db.F("a = ?", 1), db.Or(db.F("b = ?", 2), db.F("c"), db.And())), "(a = $1 and (b = $2 or c))"},
		{db.Where(db.And(), db.Or()), ""},
		{db.Where(db.F("a")), "where a"},
		{db.Join(", ", db.F("?", 1), db.Frag{}, db.F("?", 2)), "$1, $2"},
		{db.In(db.Raw("id"), []string{}), "false"},
		{db.NotIn(db.Raw("id"), []string{}), "true"},
		{db.In(db.Raw("id"), []string{"a"}), "id in ($1)"},
	}
	for _, c := range cases {
		got, _, err := c.f.Build()
		if err != nil || got != c.want {
			t.Errorf("got %q %v, want %q", got, err, c.want)
		}
	}
	for _, f := range []db.Frag{db.F("?"), db.F("", 1), db.F("?", js.Undef), db.And(db.F("?")),
		db.UpdateSet(db.Foods, js.NewObject("nope", 1)), db.InsertInto(db.Foods)} {
		if _, _, err := f.Build(); err == nil {
			t.Error("no error")
		}
	}
}

var (
	spaces   = regexp.MustCompile(`\s+`)
	brackets = regexp.MustCompile(`\s*([(),])\s*`)
)

func normal(sql string) string {
	sql = strings.ReplaceAll(strings.ToLower(sql), `"foods".`, "")
	return brackets.ReplaceAllString(spaces.ReplaceAllString(sql, " "), "$1")
}

func TestSQLMatchesDrizzle(t *testing.T) {
	v, err := js.Parse(drizzle(t, "postgres://localhost/unused", "statements"))
	if err != nil {
		t.Fatal(err)
	}
	when := time.Date(2024, 3, 4, 5, 6, 7, 89_000_000, time.UTC)
	obj := js.NewObject
	prefs := db.UpdateSet(db.UserPreferences, obj("waterGoalMl", 5.0, "updatedAt", when, "biologicalSex", nil, "timeZone", js.Undef))
	id := userID
	got := []db.Frag{
		db.InsertInto(db.Foods,
			obj("userId", id, "name", "a", "brand", nil, "servingSize", 0.1, "servingUnit", "g", "calories", 1e-7,
				"protein", 3.4e38, "carbs", 1.0, "fat", 2.0, "fiber", 3.0, "additives", []string{`a "b"`, `c\d`}, "createdAt", when),
			obj("id", id, "userId", id, "name", "b", "servingSize", 1.0, "servingUnit", "ml", "calories", 1.0,
				"protein", 1.0, "carbs", 1.0, "fat", 1.0, "fiber", 1.0, "isFavorite", false, "brand", js.Undef, "updatedAt", db.Raw("now()")),
		).Append(db.Foods.Returning()),
		db.InsertInto(db.UserPreferences, obj("userId", id, "customNutrientReferences", obj("iron", 8.0, "2", 1.0), "waterGoalMl", 5.0)).
			Append(db.F(`on conflict ("user_id") do update set ?`, prefs)),
		db.F("update ? set ? where ?", db.Raw(`"foods"`),
			db.UpdateSet(db.Foods, obj("updatedAt", when, "name", "n", "brand", nil, "rating", js.Undef, "additives", []string{},
				"calories", db.F(`"foods"."calories" + ?`, 1.5))),
			db.And(db.F(`"id" = ?`, id), db.In(db.Raw(`"user_id"`), []string{id, id}))),
		db.InsertInto(db.AppSettings, obj("key", "k", "value", "v")).Append(db.Raw("on conflict do nothing")),
	}
	for i, want := range v.([]any) {
		w := want.(*js.Object)
		sql, params, err := got[i].Build()
		if err != nil {
			t.Fatal(err)
		}
		if a, b := normal(sql), normal(w.Get("sql").(string)); a != b {
			t.Errorf("statement %d:\n go:      %s\n drizzle: %s", i, a, b)
		}
		values := make([]any, len(params))
		for k, p := range params {
			if p != nil {
				values[k] = *p
			}
		}
		// postgres.js turns booleans into t and f after Drizzle.
		expected := w.Get("params").([]any)
		for k, p := range expected {
			switch x := p.(type) {
			case bool:
				expected[k] = map[bool]string{true: "t", false: "f"}[x]
			case float64:
				expected[k] = js.NumberString(x)
			}
		}
		if a, b := string(js.Stringify(values)), string(js.Stringify(expected)); a != b {
			t.Errorf("statement %d parameters:\n go:      %s\n drizzle: %s", i, a, b)
		}
	}
}

type labelled struct {
	db.FoodLabelsRow
	Food  db.FoodsRow  `db:"food."`
	Owner *db.UsersRow `db:"owner."`
}

func TestQueries(t *testing.T) {
	_, d := migrated(t)
	ctx := context.Background()
	obj := js.NewObject

	user, err := db.One[db.UsersRow](ctx, d, db.InsertInto(db.Users, obj("email", "a@b.c")).Append(db.Users.Returning()))
	if err != nil || user.ID == "" || user.CreatedAt == nil || *user.Locale != "en" || user.Name != nil {
		t.Fatal(user, err)
	}
	food, err := db.One[db.FoodsRow](ctx, d, db.InsertInto(db.Foods, obj("userId", user.ID, "name", "Banana",
		"servingSize", 100.0, "servingUnit", "g", "calories", 89.0, "protein", 1.1, "carbs", 23.0, "fat", 0.3, "fiber", 2.6,
		"barcode", "1")).Append(db.Foods.Returning()))
	if err != nil {
		t.Fatal(err)
	}
	upsert := func(label string) db.Frag {
		return db.InsertInto(db.FoodLabels, obj("foodId", food.ID, "userId", user.ID, "label", label, "source", "user")).
			Append(db.F(`on conflict ("food_id", "label") do update set ?`,
				db.UpdateSet(db.FoodLabels, obj("confidence", 0.5))), db.FoodLabels.Returning())
	}
	for range 2 {
		if _, err := db.One[db.FoodLabelsRow](ctx, d, upsert("banana")); err != nil {
			t.Fatal(err)
		}
	}

	for _, owner := range []bool{true, false} {
		rows, err := db.All[labelled](ctx, d, db.F(`select ?, ?, ? from food_labels l join foods f on f.id = l.food_id
			left join users o on o.id = l.user_id and ? ?`, db.FoodLabels.Columns("l"), db.Foods.ColumnsAs("f", "food."),
			db.Users.ColumnsAs("o", "owner."), owner, db.Where(db.F("l.user_id = ?", user.ID))))
		if err != nil || len(rows) != 1 || rows[0].Food.Name != "Banana" || rows[0].Label != "banana" || (rows[0].Owner != nil) != owner {
			t.Fatal(rows, err)
		}
	}

	type partial struct {
		ID, Name string
	}
	if _, err := db.All[partial](ctx, d, db.Raw("select id from foods")); err == nil {
		t.Fatal("unmatched column accepted")
	}
	type two struct {
		ID   string `db:"id"`
		Name string `db:"name"`
	}
	if _, err := db.All[two](ctx, d, db.Raw("select id from foods")); err == nil {
		t.Fatal("missing column accepted")
	}
	empty, err := db.All[two](ctx, d, db.Raw("select id, name from foods where false"))
	if err != nil || string(js.Stringify(empty)) != "[]" {
		t.Fatal(empty, err)
	}
	none, err := db.One[two](ctx, d, db.Raw("select id, name from foods where false"))
	if err != nil || none != nil {
		t.Fatal(none, err)
	}
	ids, err := db.All[string](ctx, d, db.F("select id from foods where ? and name = any(?)",
		db.In(db.Raw("id"), []string{food.ID}), []string{"Banana", "x"}))
	if err != nil || len(ids) != 1 {
		t.Fatal(ids, err)
	}
	n, err := db.Exec(ctx, d, db.F("update foods set ? where id = ?", db.UpdateSet(db.Foods, obj("rating", 4.0)), food.ID))
	if err != nil || n != 1 {
		t.Fatal(n, err)
	}

	_, err = db.Exec(ctx, d, db.InsertInto(db.Foods, obj("userId", user.ID, "name", "Again", "servingSize", 1.0,
		"servingUnit", "g", "calories", 1.0, "protein", 1.0, "carbs", 1.0, "fat", 1.0, "fiber", 1.0, "barcode", "1")))
	if !db.IsUnique(err, "barcode") || db.IsUnique(err, "label") || db.ConstraintName(err) != "idx_foods_barcode" ||
		db.PgError(err).Detail == "" || !db.IsDatabaseError(err) || db.IsTransient(err) {
		t.Fatalf("%#v", err)
	}
}

func TestTransactions(t *testing.T) {
	_, d := migrated(t)
	ctx := context.Background()
	add := func(q db.Q, key string) error {
		_, err := db.Exec(ctx, q, db.InsertInto(db.AppSettings, js.NewObject("key", key, "value", true)))
		return err
	}
	keys := func() string {
		got, err := db.All[string](ctx, d, db.Raw("select key from app_settings order by key"))
		if err != nil {
			t.Fatal(err)
		}
		return strings.Join(got, " ")
	}
	boom := errors.New("boom")

	err := d.Tx(ctx, func(tx *db.Tx) error {
		if err := add(tx, "a"); err != nil {
			return err
		}
		if err := tx.Tx(ctx, func(sp *db.Tx) error { add(sp, "gone"); return boom }); err != boom {
			t.Error(err)
		}
		if err := tx.Tx(ctx, func(sp *db.Tx) error { return add(sp, "a") }); !db.IsUnique(err, "") {
			t.Error(err)
		}
		return tx.Tx(ctx, func(sp *db.Tx) error {
			return sp.Tx(ctx, func(inner *db.Tx) error { return add(inner, "b") })
		})
	})
	if err != nil || keys() != "a b" {
		t.Fatal(err, keys())
	}
	if err := d.Tx(ctx, func(tx *db.Tx) error { add(tx, "c"); return boom }); err != boom || keys() != "a b" {
		t.Fatal(err, keys())
	}
	// A failed statement rolls back even when the callback swallows its error.
	err = d.Tx(ctx, func(tx *db.Tx) error {
		add(tx, "d")
		add(tx, "a")
		return nil
	})
	if !db.IsUnique(err, "") || keys() != "a b" {
		t.Fatal(err, keys())
	}
	func() {
		defer func() { recover() }()
		d.Tx(ctx, func(tx *db.Tx) error { add(tx, "e"); panic("x") })
	}()
	for range 10 {
		if err := add(d, "a"); !db.IsUnique(err, "") {
			t.Fatal(err)
		}
	}
	if keys() != "a b" {
		t.Fatal(keys())
	}
}

func TestRetryAndReconnect(t *testing.T) {
	_, d := migrated(t)
	ctx := context.Background()
	calls := 0
	err := db.Retry(ctx, func() error {
		calls++
		_, err := db.Exec(ctx, d, db.Raw("select pg_terminate_backend(pg_backend_pid())"))
		if calls > 1 {
			return nil
		}
		if db.PgError(err) == nil {
			t.Error(err)
		}
		return errors.New("write: broken pipe")
	})
	if err != nil || calls != 2 {
		t.Fatal(err, calls)
	}
	c := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
	c.URL = "postgres://x:y@127.0.0.1:1/z"
	down, err := db.Open(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer down.Close()
	if err := down.Ping(ctx); !db.IsTransient(err) || !db.IsDatabaseError(err) {
		t.Fatal(err)
	}
}

func TestConfig(t *testing.T) {
	env := map[string]string{"DATABASE_URL": "postgres://u@h/d", "DATABASE_POOL_MAX": "0x10",
		"DATABASE_IDLE_TIMEOUT_SECONDS": "", "DATABASE_STATEMENT_TIMEOUT_MS": "soon", "DATABASE_APPLICATION_NAME": ""}
	c := db.ConfigFromEnv(func(k string) (string, bool) { v, ok := env[k]; return v, ok })
	want := db.Config{URL: "postgres://u@h/d", PoolMax: 16, IdleTimeoutSeconds: 0, ConnectTimeoutSeconds: 10,
		StatementTimeoutMs: 30000, MaxLifetimeSeconds: 1800}
	if c != want {
		t.Fatalf("%+v", c)
	}

	ctx := context.Background()
	u := newDatabase(t)
	def := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
	show := func(url string) string {
		t.Helper()
		def.URL = url
		d, err := db.Open(ctx, def)
		if err != nil {
			t.Fatal(err)
		}
		defer d.Close()
		got, err := db.One[string](ctx, d, db.Raw(`select current_setting('application_name') || ' ' ||
			current_setting('statement_timeout') || ' ' || current_setting('search_path')`))
		if err != nil {
			t.Fatal(err)
		}
		return *got
	}
	if got := show(u + "?sslmode=disable"); got != `bissbilanz 30s "$user", public` {
		t.Error(got)
	}
	if got := show(u + "?application_name=other&search_path=public&max=3"); got != "other 30s public" {
		t.Error(got)
	}
}
