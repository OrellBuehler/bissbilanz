package accountmerge

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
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
	name := fmt.Sprintf("godb_merge_%d_%d", os.Getpid(), time.Now().UnixNano())
	run(t, root, "create database "+name)
	t.Cleanup(func() { run(t, root, "drop database "+name+" with (force)") })
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	d := open(u.String())
	if err := d.Migrate(context.Background(), "../../../drizzle"); err != nil {
		t.Fatal(err)
	}
	app.Start(&config.Config{}, d)
	return d
}

func run(t *testing.T, d *db.DB, statement string) {
	t.Helper()
	if _, err := db.Exec(context.Background(), d, db.Raw(statement)); err != nil {
		t.Fatal(err)
	}
}

func TestEveryColumnThatNamesAUserHasARule(t *testing.T) {
	d := database(t)
	want, err := db.All[string](context.Background(), d, db.Raw(`
		select con.conrelid::regclass::text || '.' || a.attname from pg_constraint con
		join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any(con.conkey)
		where con.contype = 'f' and con.confrelid = 'users'::regclass`))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, tables := range [][]*db.Table{movedTables, runTables, ruledTables, droppedTables} {
		for _, table := range tables {
			got = append(got, table.Name+".user_id")
		}
	}
	for _, k := range keyedTables {
		got = append(got, k.table.Name+".user_id")
	}
	for _, c := range referenceColumns {
		got = append(got, c.table.Name+"."+c.name)
	}
	slices.Sort(want)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("with a rule: %v\nin the schema: %v", got, want)
	}
}

func TestTwoMergesAtOnce(t *testing.T) {
	d := database(t)
	kept, gone := "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"
	run(t, d, "insert into users (id) values ('"+kept+"'), ('"+gone+"')")
	run(t, d, "insert into weight_entries (user_id, weight_kg, entry_date, logged_at) values ('"+gone+"', 70, '2026-03-01', now())")
	results := make(chan error, 2)
	for range 2 {
		go func() { results <- Merge(context.Background(), audit.CLI, kept, Choice{OtherID: gone, Prefer: "this"}) }()
	}
	var refused *api.Error
	switch a, b := <-results, <-results; {
	case (a == nil) == (b == nil):
		t.Fatalf("one of two should have merged: %v, %v", a, b)
	case !errors.As(errors.Join(a, b), &refused) || refused.Status != 404:
		t.Errorf("the other one: %v, %v", a, b)
	}
	owners, err := db.All[string](context.Background(), d, db.Raw("select user_id from weight_entries"))
	if err != nil || !slices.Equal(owners, []string{kept}) {
		t.Errorf("weights belong to %v (%v)", owners, err)
	}
}
