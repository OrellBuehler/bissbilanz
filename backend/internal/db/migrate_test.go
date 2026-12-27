package db_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

const catalog = `
select line from (
	select format('column %s.%s.%s %s null=%s default=%s', table_schema, table_name, ordinal_position || ' ' || column_name, udt_name, is_nullable, column_default) as line
	from information_schema.columns where table_schema in ('public', 'drizzle')
	union all select format('constraint %s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) from pg_constraint
	where connamespace::regnamespace::text in ('public', 'drizzle')
	union all select 'index ' || indexdef from pg_indexes where schemaname in ('public', 'drizzle')
	union all select format('enum %s %s', t.typname, string_agg(e.enumlabel, ',' order by e.enumsortorder))
	from pg_type t join pg_enum e on e.enumtypid = t.oid group by t.typname
	union all select 'trigger ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
	union all select 'function ' || pg_get_functiondef(p.oid) from pg_proc p
	where p.pronamespace = 'public'::regnamespace
	union all select 'sequence ' || sequence_schema || '.' || sequence_name from information_schema.sequences
) s order by line`

const applied = `select id::text || ' ' || hash || ' ' || created_at::text from drizzle.__drizzle_migrations order by id`

func lines(t *testing.T, d *db.DB, sql string) string {
	t.Helper()
	out, err := db.All[string](context.Background(), d, db.Raw(sql))
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(out, "\n")
}

func same(t *testing.T, what, got, want string) {
	t.Helper()
	if got == want {
		return
	}
	g, w := strings.Split(got, "\n"), strings.Split(want, "\n")
	for i := 0; i < len(g) || i < len(w); i++ {
		if i >= len(g) || i >= len(w) || g[i] != w[i] {
			t.Fatalf("%s differs at line %d:\n go:      %.600v\n drizzle: %.600v", what, i+1, g[min(i, len(g)-1)], w[min(i, len(w)-1)])
		}
	}
}

// shortJournal is the drizzle folder cut off after n migrations.
func shortJournal(t *testing.T, n int) string {
	t.Helper()
	dir := t.TempDir()
	data, err := os.ReadFile(repo + "/drizzle/meta/_journal.json")
	if err != nil {
		t.Fatal(err)
	}
	var journal struct {
		Version string           `json:"version"`
		Dialect string           `json:"dialect"`
		Entries []map[string]any `json:"entries"`
	}
	if err := json.Unmarshal(data, &journal); err != nil {
		t.Fatal(err)
	}
	journal.Entries = journal.Entries[:n]
	os.Mkdir(filepath.Join(dir, "meta"), 0o755)
	for _, e := range journal.Entries {
		name := e["tag"].(string) + ".sql"
		sql, err := os.ReadFile(filepath.Join(repo, "drizzle", name))
		if err != nil {
			t.Fatal(err)
		}
		os.WriteFile(filepath.Join(dir, name), sql, 0o644)
	}
	out, _ := json.Marshal(journal)
	os.WriteFile(filepath.Join(dir, "meta", "_journal.json"), out, 0o644)
	return dir
}

func TestMigrateMatchesDrizzle(t *testing.T) {
	ctx := context.Background()
	goURL, goDB := migrated(t)
	tsURL := newDatabase(t)
	drizzle(t, tsURL, "migrate", "drizzle")
	tsDB := open(t, tsURL)

	schema, rows := lines(t, goDB, catalog), lines(t, goDB, applied)
	same(t, "schema", schema, lines(t, tsDB, catalog))
	same(t, "migrations", rows, lines(t, tsDB, applied))

	if err := tsDB.Migrate(ctx, repo+"/drizzle"); err != nil {
		t.Fatal(err)
	}
	drizzle(t, goURL, "migrate", "drizzle")
	for name, d := range map[string]*db.DB{"go on drizzle": tsDB, "drizzle on go": goDB} {
		same(t, name+": schema", lines(t, d, catalog), schema)
		same(t, name+": migrations", lines(t, d, applied), rows)
	}
}

func TestMigrateContinuesAcrossServers(t *testing.T) {
	ctx := context.Background()
	_, want := migrated(t)
	short := shortJournal(t, 40)

	a := newDatabase(t)
	drizzle(t, a, "migrate", short)
	aDB := open(t, a)
	if err := aDB.Migrate(ctx, repo+"/drizzle"); err != nil {
		t.Fatal(err)
	}

	b := newDatabase(t)
	bDB := open(t, b)
	if err := bDB.Migrate(ctx, short); err != nil {
		t.Fatal(err)
	}
	drizzle(t, b, "migrate", "drizzle")

	for _, d := range []*db.DB{aDB, bDB} {
		same(t, "schema", lines(t, d, catalog), lines(t, want, catalog))
		same(t, "migrations", lines(t, d, applied), lines(t, want, applied))
	}
}

func TestMigrateRollsBack(t *testing.T) {
	d := open(t, newDatabase(t))
	dir := shortJournal(t, 2)
	files, _ := filepath.Glob(filepath.Join(dir, "0001*.sql"))
	os.WriteFile(files[0], []byte("select 1;--> statement-breakpoint\nselect nope"), 0o644)
	if err := d.Migrate(context.Background(), dir); db.PgError(err) == nil {
		t.Fatalf("got %v", err)
	}
	if got := lines(t, d, `select coalesce(to_regclass('public.users')::text, 'none')`); got != "none" {
		t.Fatalf("first migration stayed: %s", got)
	}
}
