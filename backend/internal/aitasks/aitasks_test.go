package aitasks

// The vectors of backend/tools/vectors/aitasks.ts. They run on a database of
// their own beside the one of the comparison runs (PARITY_DATABASE_URL), and
// are skipped when there is none.

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const nobody = "00000000-0000-4000-8000-000000000009"

func database(t *testing.T, uploads string) {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	ctx := context.Background()
	load := func(url string) *config.Config {
		return config.Load(func(name string) (string, bool) {
			switch name {
			case "DATABASE_URL":
				return url, true
			case "UPLOAD_DIR":
				return uploads, true
			}
			return "", false
		})
	}
	open := func(url string) (*db.DB, error) {
		d, err := db.Open(ctx, load(url).Database)
		if err == nil {
			err = d.Ping(ctx)
		}
		return d, err
	}
	server, err := open(admin)
	if err != nil {
		t.Skipf("no database: %v", err)
	}
	name := "aitasks_replay_" + strconv.Itoa(os.Getpid())
	run := func(d *db.DB, sql string) {
		t.Helper()
		if _, err := db.Exec(ctx, d, db.Raw(sql)); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	run(server, `CREATE DATABASE "`+name+`"`)
	url := regexp.MustCompile(`/[^/]*$`).ReplaceAllString(admin, "/"+name)
	d, err := open(url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		d.Close()
		run(server, `DROP DATABASE "`+name+`" WITH (FORCE)`)
		server.Close()
	})
	files, err := filepath.Glob("../../../drizzle/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatal("no migrations", err)
	}
	for _, file := range files {
		sql, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		run(d, string(sql))
	}
	app.Start(load(url), d)
}

var (
	uuids = regexp.MustCompile(`[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}`)
	times = regexp.MustCompile(`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)`)
	refs  = regexp.MustCompile(`"\$(\d+)"|"TODAY"`)
)

func outcome(task *db.AITasksRow, err error) any {
	var invalid *zod.Error
	var refused *api.Error
	switch {
	case errors.As(err, &invalid):
		return "invalid"
	case errors.As(err, &refused):
		return refused.Message
	case err != nil:
		return "failed"
	case task == nil:
		return nil
	}
	return Serialize(task, nil, nil)
}

func perform(ctx context.Context, t *testing.T, op, user string, args []any) any {
	t.Helper()
	arg := func(i int) any {
		if i < len(args) {
			return args[i]
		}
		return nil
	}
	str := func(v any) string { s, _ := v.(string); return s }
	strs := func(v any) []string {
		list, ok := v.([]any)
		if !ok {
			return nil
		}
		out := []string{}
		for _, item := range list {
			out = append(out, str(item))
		}
		return out
	}
	object := func(i int) *js.Object {
		if o, ok := arg(i).(*js.Object); ok {
			return o
		}
		return js.NewObject()
	}
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	switch op {
	case "create":
		return outcome(Create(ctx, user, arg(0)))
	case "update":
		return outcome(Update(ctx, user, str(arg(0)), arg(1), nil))
	case "dismiss":
		o := object(3)
		return outcome(DismissByAgent(ctx, user, str(arg(0)), str(arg(1)), str(arg(2)), DismissOptions{
			OnlyIfPending: o.Get("onlyIfPending") == true, CreatedEntryIDs: strs(o.Get("createdEntryIds"))}))
	case "completeBy":
		o := object(1)
		return outcome(CompleteBy(ctx, app.DB(), user, str(arg(0)), str(o.Get("resultSummary")),
			strs(o.Get("entryIds")), str(o.Get("processedBy"))))
	case "acknowledge":
		n, err := Acknowledge(ctx, user, strs(arg(0)))
		must(err)
		return n
	case "list":
		o := object(0)
		options := ListOptions{Status: str(o.Get("status"))}
		if v, ok := o.Get("acknowledged").(bool); ok {
			options.Acknowledged = &v
		}
		if v, ok := o.Get("limit").(float64); ok {
			n := int(v)
			options.Limit = &n
		}
		if v, ok := o.Get("offset").(float64); ok {
			n := int(v)
			options.Offset = &n
		}
		tasks, total, err := List(ctx, user, options)
		must(err)
		ids := []any{}
		for _, task := range tasks {
			ids = append(ids, task.ID)
		}
		return js.NewObject("ids", ids, "total", total)
	case "delete":
		ok, err := Delete(ctx, user, str(arg(0)))
		must(err)
		return ok
	}
	must(Cleanup(ctx))
	return nil
}

func TestStore(t *testing.T) {
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := js.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	vectors := parsed.(*js.Object).Get("steps").([]any)[0].(*js.Object)

	uploads := t.TempDir()
	database(t, uploads)
	ctx := context.Background()
	for _, statement := range vectors.Get("seed").([]any) {
		if _, err := db.Exec(ctx, app.DB(), db.Raw(statement.(string))); err != nil {
			t.Fatal(err)
		}
	}
	for n := range 12 {
		if err := os.WriteFile(filepath.Join(uploads, fmt.Sprintf("aa%d.webp", n)), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	today, err := dates.Today("Pacific/Kiritimati")
	if err != nil {
		t.Fatal(err)
	}

	made := map[string]string{}
	stable := func(v any) string {
		s := uuids.ReplaceAllStringFunc(string(js.Stringify(v)), func(id string) string {
			if strings.HasPrefix(id, "00000000-") {
				return id
			}
			if made[id] == "" {
				made[id] = fmt.Sprintf("<id%d>", len(made))
			}
			return made[id]
		})
		s = times.ReplaceAllStringFunc(s, func(at string) string {
			parsed, err := time.Parse(time.RFC3339Nano, at)
			if err != nil {
				return at
			}
			age := time.Since(parsed)
			days := math.Round(age.Hours() / 24)
			if days < 1000 && math.Abs(age.Hours()-days*24) < 1.0/6 {
				return fmt.Sprintf("<%d days ago>", int(days))
			}
			return at
		})
		return strings.ReplaceAll(s, `"`+today+`"`, `"TODAY"`)
	}

	ids := []string{}
	for i, raw := range vectors.Get("steps").([]any) {
		step := raw.(*js.Object)
		op := step.Get("op").(string)
		user, ok := step.Get("user").(string)
		if !ok {
			user = "00000000-0000-4000-8000-000000000001"
		}
		args := refs.ReplaceAllStringFunc(string(js.Stringify(step.Get("args"))), func(ref string) string {
			value := today
			if m := refs.FindStringSubmatch(ref); m[1] != "" {
				n, _ := strconv.Atoi(m[1])
				value = nobody
				if n < len(ids) {
					value = ids[n]
				}
			}
			return `"` + value + `"`
		})
		resolved, err := js.Parse([]byte(args))
		if err != nil {
			t.Fatal(err)
		}
		result := perform(ctx, t, op, user, resolved.([]any))
		id := nobody
		if o, ok := result.(*js.Object); ok {
			if made, ok := o.Get("id").(string); ok {
				id = made
			}
		}
		ids = append(ids, id)

		rows, err := db.One[string](ctx, app.DB(), db.Raw("select json_agg(t order by created_at)::text from ai_tasks t"))
		if err != nil {
			t.Fatal(err)
		}
		stored, err := js.Parse([]byte(*rows))
		if err != nil {
			t.Fatal(err)
		}
		entries, err := os.ReadDir(uploads)
		if err != nil {
			t.Fatal(err)
		}
		files := []any{}
		for _, e := range entries {
			files = append(files, e.Name())
		}
		slices.SortFunc(files, func(a, b any) int { return strings.Compare(a.(string), b.(string)) })

		for _, check := range []struct {
			what string
			got  any
		}{{"result", result}, {"rows", stored}, {"files", files}} {
			if got, want := stable(check.got), string(js.Stringify(step.Get(check.what))); got != want {
				t.Errorf("step %d (%s), %s:\n got %s\nwant %s", i, op, check.what, got, want)
			}
		}
	}
}
