package planner_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/planner"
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
	name := fmt.Sprintf("godb_planner_%d_%d", os.Getpid(), time.Now().UnixNano())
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

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

var seeded = regexp.MustCompile(`^[0-9]0000000-0000-4000-8000-`)

// canonical is v as plain JSON values: ids and times made on the way are blanked, and the rows
// whose order rests on such an id are sorted by what they hold.
func canonical(t *testing.T, v any) any {
	t.Helper()
	raw := js.Stringify(v)
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	var walk func(key string, v any) any
	walk = func(key string, v any) any {
		switch v := v.(type) {
		case string:
			if uuid.MatchString(v) && !seeded.MatchString(v) {
				return "new"
			}
			if (key == "createdAt" || key == "updatedAt") && v > "2021" && v < "2090" {
				return "now"
			}
		case map[string]any:
			for k, x := range v {
				v[k] = walk(k, x)
			}
		case []any:
			for i, x := range v {
				v[i] = walk("", x)
			}
			if key != "uses" {
				slices.SortStableFunc(v, func(a, b any) int {
					x, _ := json.Marshal(a)
					y, _ := json.Marshal(b)
					return strings.Compare(string(x), string(y))
				})
			}
		}
		return v
	}
	return walk("", out)
}

// The functions only the MCP tools call, against tools/vectors/planner-db.ts.
func TestWithoutRoutes(t *testing.T) {
	d := database(t)
	app.Start(nil, d)
	ctx := context.Background()
	read := func(name string) string {
		raw, err := os.ReadFile("testdata/" + name)
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	if _, err := db.Exec(ctx, d, db.Raw(read("noroute.sql"))); err != nil {
		t.Fatal(err)
	}

	text := strings.NewReplacer(`"me"`, `"00000000-0000-4000-8000-000000000001"`,
		`"other"`, `"00000000-0000-4000-8000-000000000002"`).Replace(read("steps.json"))
	for prefix, digit := range map[string]string{"meal": "5", "item": "6", "food": "1", "recipe": "2"} {
		text = regexp.MustCompile(`"`+prefix+`([0-9])"`).ReplaceAllString(text,
			`"`+digit+`0000000-0000-4000-8000-00000000000${1}"`)
	}
	parsed, err := js.Parse([]byte(text))
	if err != nil {
		t.Fatal(err)
	}
	recorded, err := js.Parse([]byte(read("noroute.json")))
	if err != nil {
		t.Fatal(err)
	}
	want := recorded.([]any)
	steps := parsed.([]any)
	if len(steps) != len(want) {
		t.Fatalf("%d steps, %d recorded", len(steps), len(want))
	}

	for i, raw := range steps {
		step := raw.([]any)
		name, user, args := step[0].(string), step[1].(string), step[2:]
		var got any
		var err error
		switch name {
		case "plan":
			got, err = planner.PlanMeals(ctx, user, args[0])
		case "update":
			var editedAt *time.Time
			if len(args) > 2 {
				at, _ := time.Parse(time.RFC3339, args[2].(string))
				editedAt = &at
			}
			got, err = planner.Update(ctx, user, args[0].(string), args[1], editedAt)
		case "list":
			got, err = planner.ListWithLeftovers(ctx, d, user, args[0].(string), args[1].(string))
		case "build":
			period := args[0].(*js.Object)
			at := func(key string) string { s, _ := period.Get(key).(string); return s }
			got, err = planner.BuildList(ctx, user, planner.Period{From: at("from"), To: at("to"), Today: at("today")})
		case "add":
			got, err = planner.AddItems(ctx, user, args[0])
		case "edit":
			got, err = planner.EditItem(ctx, user, args[0].(string), args[1].(*js.Object))
		case "shopping":
			got, err = planner.ShoppingList(ctx, user)
		case "sql":
			_, err = db.Exec(ctx, d, db.Raw(args[0].(string)))
			if err != nil {
				t.Fatal(err)
			}
		}
		if err != nil {
			refused := js.NewObject("error", err.Error())
			var status *api.Error
			if errors.As(err, &status) {
				refused = js.NewObject("error", status.Message, "status", float64(status.Status))
			}
			got = refused
		}
		if a, b := canonical(t, got), canonical(t, want[i]); !reflect.DeepEqual(a, b) {
			x, _ := json.Marshal(a)
			y, _ := json.Marshal(b)
			t.Errorf("step %d %s %v:\n got %s\nwant %s", i, name, args, x, y)
		}
	}
}
