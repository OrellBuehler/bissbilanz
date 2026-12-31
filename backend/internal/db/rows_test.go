package db_test

import (
	"context"
	"fmt"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const userID = "00000000-0000-0000-0000-000000000001"

// readAll writes every table as Go reads it, in the shape of the Drizzle script.
func readAll(t *testing.T, d *db.DB) *js.Object {
	t.Helper()
	out := js.NewObject()
	for _, table := range db.Tables {
		r := rowReaders[table.Name]
		order := make([]string, len(table.Cols))
		for i, c := range table.Cols {
			order[i] = `"` + c.Name + `"::text`
		}
		rows, err := r.read(context.Background(), d, db.F("select ? from ? order by ?",
			table.Columns(table.Name), db.Raw(`"`+table.Name+`"`), db.Raw(strings.Join(order, ", "))))
		if err != nil {
			t.Fatalf("%s: %v", table.Name, err)
		}
		out.Set(table.Name, rows)
	}
	return out
}

func compareRows(t *testing.T, u string, d *db.DB) {
	t.Helper()
	got := readAll(t, d)
	v, err := js.Parse(drizzle(t, u, "read"))
	if err != nil {
		t.Fatal(err)
	}
	want := v.(*js.Object)
	for _, table := range db.Tables {
		g, w := string(js.Stringify(got.Get(table.Name))), string(js.Stringify(want.Get(table.Name)))
		if g != w {
			t.Errorf("%s:\n go:      %s\n drizzle: %s", table.Name, g, w)
		}
	}
}

func goWrite(t *testing.T, d *db.DB) {
	t.Helper()
	ctx := context.Background()
	when := time.Date(2024, 3, 4, 5, 6, 7, 89_000_000, time.UTC)
	insert := func(table *db.Table, rows ...*js.Object) {
		t.Helper()
		if _, err := db.Exec(ctx, d, db.InsertInto(table, rows...)); err != nil {
			t.Fatalf("%s: %v", table.Name, err)
		}
	}
	obj := js.NewObject
	insert(db.Users, obj("id", userID, "name", "Drizzle "+js.FromUnits([]uint16{0xd800})+" ü 😀", "createdAt", when))
	insert(db.Foods, obj(
		"userId", userID, "name", `back\slash "quote"`, "servingSize", 0.1, "servingUnit", "fl_oz",
		"calories", 1234.567, "protein", 1e-7, "carbs", 3.4e38, "fat", 0.0, "fiber", 1.0/3,
		"additives", []any{"a,b", `"c"`, `d\e`, "{f}", "", "NULL", " g "},
		"isFavorite", true, "rating", 5.0, "unknownKey", "ignored",
		"createdAt", time.Date(1900, 1, 1, 0, 0, 0, 1_000_000, time.UTC),
		"updatedAt", time.Date(9999, 12, 31, 23, 59, 59, 999_000_000, time.UTC),
	))
	nutrients := obj("b", 1.0, "10", 2.0, "2", 0.1, "ü", 1e-7, "a", nil, "nested", obj("z", []any{nil, obj(), []any{}}))
	insert(db.FoodEntries, obj("userId", userID, "date", "0001-01-01", "mealType", "Lunch", "servings", 2,
		"quickCalories", 1.0, "quickNutrients", nutrients))
	insert(db.AppSettings,
		obj("key", "string", "value", "123"), obj("key", "text", "value", "plain"),
		obj("key", "number", "value", 3.4e38), obj("key", "bool", "value", false))
	insert(db.UserPreferences, obj("userId", userID))
	insert(db.TotpCredentials, obj("userId", userID, "secret", "s", "lastUsedStep", float64(1<<40)))
	insert(db.ClaudeAccess, obj("userId", userID, "monthlyBudgetUsd", 12.3))
	insert(db.Supplements, obj("userId", userID, "name", "D3", "scheduleType", "weekly",
		"scheduleDays", []int{0, 6}, "reminderTimes", []string{}))
}

// Generated ids and the database's now() differ between two writes.
const normalise = `
update foods set id = '00000000-0000-0000-0000-000000000002';
update food_entries set id = '00000000-0000-0000-0000-000000000003', eaten_at = '2024-01-01Z', created_at = '2024-01-01Z', updated_at = '2024-01-01Z';
update users set updated_at = '2024-01-01Z';
update foods set server_modified_at = '2024-01-01Z';
update app_settings set updated_at = '2024-01-01Z';
update user_preferences set updated_at = '2024-01-01Z';
update totp_credentials set created_at = '2024-01-01Z';
update claude_access set id = '00000000-0000-0000-0000-000000000004', created_at = '2024-01-01Z', updated_at = '2024-01-01Z';
update oauth_clients set id = md5(client_id)::uuid, created_at = '2024-01-01Z';
update supplements set id = '00000000-0000-0000-0000-000000000005', created_at = '2024-01-01Z', updated_at = '2024-01-01Z';`

func TestRoundTrip(t *testing.T) {
	ctx := context.Background()
	results := map[string]string{}
	for _, writer := range []string{"go", "drizzle"} {
		u, d := migrated(t)
		if writer == "go" {
			goWrite(t, d)
		} else {
			drizzle(t, u, "write", userID)
		}
		compareRows(t, u, d)
		// The triggers would stamp server_modified_at again.
		if _, err := db.Exec(ctx, d, db.Raw("set session_replication_role = replica;"+normalise)); err != nil {
			t.Fatal(err)
		}
		results[writer] = string(js.Stringify(readAll(t, d)))
	}
	same(t, "written rows", strings.ReplaceAll(results["go"], ",", ",\n"), strings.ReplaceAll(results["drizzle"], ",", ",\n"))
}

// Microseconds are cut to milliseconds, and old years are read as Bun reads them.
func TestStoredTimestampsAndDates(t *testing.T) {
	u, d := migrated(t)
	ctx := context.Background()
	stamps := []string{
		"2024-01-01 12:00:00.999999+00", "0001-01-01 00:00:00+00", "0005-11-25 10:11:12.5+00", "0050-03-01 10:00:00+00",
		"0099-06-01 10:00:00.123456+00", "0100-01-01 00:00:00+00", "0013-01-01 00:00:00+00", "1900-01-01 00:00:00+00",
		"9999-12-31 23:59:59.999999+00", "10000-01-01 00:00:00+00", "2024-01-01 00:00:00+00 BC", "infinity",
		"1969-12-31 23:59:59.9999+00",
	}
	for i, s := range stamps {
		if _, err := db.Exec(ctx, d, db.F("insert into users (id, created_at, updated_at) values (?, ?, ?)",
			fmt.Sprintf("00000000-0000-0000-0000-%012d", i), s, s)); err != nil {
			t.Fatal(s, err)
		}
	}
	for i, date := range []string{"0001-01-01", "1900-02-28", "9999-12-31"} {
		if _, err := db.Exec(ctx, d, db.F("insert into day_properties (user_id, date) values (?, ?)",
			fmt.Sprintf("00000000-0000-0000-0000-%012d", i), date)); err != nil {
			t.Fatal(err)
		}
	}
	compareRows(t, u, d)

	raw, err := db.One[string](ctx, d, db.Raw("select created_at from users where id = '"+userID+"'"))
	if err != nil || *raw != "0001-01-01 00:00:00+00" {
		t.Fatal(raw, err)
	}
}

func TestSpecialValues(t *testing.T) {
	_, d := migrated(t)
	ctx := context.Background()
	lone := js.FromUnits([]uint16{'a', 0xdc00})
	name, err := db.One[string](ctx, d, db.F("select ?::text", lone))
	if err != nil || *name != "a\uFFFD" {
		t.Fatalf("lone surrogate in text: %v %v", name, err)
	}
	_, err = db.Exec(ctx, d, db.InsertInto(db.Users, js.NewObject("name", "a\x00b")))
	if e := db.PgError(err); e == nil || e.Code != "22021" {
		t.Fatalf("NUL in text: %v", err)
	}
	for _, v := range []string{"a\x00b", lone} {
		_, err = db.Exec(ctx, d, db.InsertInto(db.AppSettings, js.NewObject("key", "k", "value", v)))
		if db.PgError(err) == nil {
			t.Fatalf("jsonb accepted %q: %v", v, err)
		}
	}
	for _, v := range []float64{math.Inf(1), math.Inf(-1), math.NaN()} {
		got, err := db.One[float64](ctx, d, db.F("select ?::real", v))
		if err != nil || js.NumberString(*got) != js.NumberString(v) {
			t.Fatal(v, got, err)
		}
	}
	_, err = db.One[float64](ctx, d, db.F("select ?::real", 1e39))
	if e := db.PgError(err); e == nil || e.Code != "22003" {
		t.Fatalf("1e39 into real: %v", err)
	}
	for _, v := range []float64{0.1, 1234.567, 1e-7, 3.4e38} {
		got, err := db.One[float64](ctx, d, db.F("select ?::real", v))
		if err != nil || *got != v {
			t.Fatal(v, got, err)
		}
	}

	o, err := db.One[*js.Object](ctx, d, db.Raw(`select 1::int8 as big, 1.50::numeric as n, 2 as i, true as b,
		'2024-01-02 03:04:05.123456+00'::timestamptz as at, '{"b":1,"2":"x","10":null}'::jsonb as j,
		'"5"'::jsonb as s, array['a', 'b c', null] as words, array[1, 2] as ints, null::text as gone`))
	if err != nil {
		t.Fatal(err)
	}
	want := `{"big":"1","n":"1.50","i":2,"b":true,"at":"2024-01-02 03:04:05.123456+00","j":{"2":"x","10":null,"b":1},"s":"5","words":["a","b c","NULL"],"ints":[1,2],"gone":null}`
	if got := string(js.Stringify(*o)); got != want {
		t.Fatalf("raw values:\n got  %s\n want %s", got, want)
	}
	count, err := db.One[int](ctx, d, db.Raw("select count(*) from users"))
	if err != nil || *count != 0 {
		t.Fatal(count, err)
	}
}

// Every table takes a row that holds only what has no default.
func TestRequiredColumnsOnly(t *testing.T) {
	_, d := migrated(t)
	ctx := context.Background()
	overrides := map[string]map[string]any{
		"admin_audit_log":           {"action": "admin.grant"},
		"ai_models":                 {"provider": "openrouter"},
		"ai_tasks":                  {"description": "x"},
		"chat_messages":             {"role": "user", "status": "completed"},
		"chat_message_log":          {"role": "user"},
		"chat_runs":                 {"status": "queued"},
		"chat_raw_messages":         {"role": "user"},
		"oauth_authorization_codes": {"codeChallengeMethod": "S256"},
		"chat_tool_calls":           {"kind": "read"},
		"claude_task_messages":      {"role": "user"},
		"favorite_meal_timeframes":  {"endMinute": 2},
		"fasting_sessions":          {"endedAt": time.Unix(1e9, 0)},
		"food_entries":              {"quickCalories": 1.0},
		"planned_meals":             {"quickName": "x"},
		"reminders":                 {"kind": "weight", "time": "08:00"},
		"shopping_items":            {"category": "x"},
	}
	err := d.Tx(ctx, func(tx *db.Tx) error {
		// Foreign keys are not what is tested here.
		if _, err := db.Exec(ctx, tx, db.Raw("set local session_replication_role = replica")); err != nil {
			return err
		}
		for _, table := range db.Tables {
			row := js.NewObject()
			for _, c := range table.Cols {
				if v, ok := overrides[table.Name][c.Key]; ok {
					row.Set(c.Key, v)
					continue
				}
				if !c.NotNull || c.HasDefault {
					continue
				}
				row.Set(c.Key, map[db.Kind]any{
					db.KindUUID: userID, db.KindText: "1", db.KindReal: 1.0, db.KindInteger: 1.0, db.KindBigint: 1.0,
					db.KindNumeric: 1.0, db.KindBoolean: false, db.KindTimestamptz: time.Unix(1, 0), db.KindDate: "2024-01-01",
					db.KindJsonb: js.NewObject(), db.KindTextArray: []string{"a"}, db.KindIntArray: []int{1},
					db.KindEnum: enumValue(t, tx, table.Name, c.Name),
				}[c.Kind])
			}
			err := tx.Tx(ctx, func(sp *db.Tx) error {
				n, err := db.Exec(ctx, sp, db.InsertInto(table, row))
				if err == nil && n != 1 {
					err = fmt.Errorf("%d rows", n)
				}
				return err
			})
			if err != nil {
				t.Errorf("%s: %v", table.Name, err)
				continue
			}
			r := rowReaders[table.Name]
			if _, err := r.read(ctx, tx, db.F("select ? from ?", table.Columns(""), db.Raw(table.Name))); err != nil {
				t.Errorf("%s: %v", table.Name, err)
			}
			if _, err := r.read(ctx, tx, db.F("delete from ? ?", db.Raw(table.Name), table.Returning())); err != nil {
				t.Errorf("%s: %v", table.Name, err)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func enumValue(t *testing.T, q db.Q, table, column string) string {
	v, err := db.One[string](context.Background(), q, db.F(`select e.enumlabel from information_schema.columns c
		join pg_type t on t.typname = c.udt_name join pg_enum e on e.enumtypid = t.oid
		where c.table_name = ? and c.column_name = ? order by e.enumsortorder limit 1`, table, column))
	if err != nil {
		t.Fatal(err)
	}
	if v == nil {
		return ""
	}
	return *v
}
