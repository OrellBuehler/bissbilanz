package db_test

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

const repo = "../../.."

type rowReader struct {
	table *db.Table
	read  func(context.Context, db.Q, db.Frag) (any, error)
}

func read[T any](ctx context.Context, q db.Q, f db.Frag) (any, error) { return db.All[T](ctx, q, f) }

func adminURL() string {
	if u := os.Getenv("PARITY_DATABASE_URL"); u != "" {
		return u
	}
	return "postgres://parity:parity@localhost:55432/parity"
}

func open(t *testing.T, u string) *db.DB {
	t.Helper()
	c := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
	c.URL = u
	d, err := db.Open(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	return d
}

// newDatabase creates an empty godb_* database and drops it after the test.
func newDatabase(t *testing.T) string {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	admin := open(t, adminURL())
	if err := admin.Ping(ctx); err != nil {
		t.Skipf("no PostgreSQL: %v", err)
	}
	name := fmt.Sprintf("godb_%d_%d", os.Getpid(), time.Now().UnixNano())
	if _, err := db.Exec(ctx, admin, db.Raw("create database "+name)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(context.Background(), admin, db.Raw("drop database "+name+" with (force)")); err != nil {
			t.Error(err)
		}
	})
	u, err := url.Parse(adminURL())
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	return u.String()
}

func migrated(t *testing.T) (string, *db.DB) {
	t.Helper()
	u := newDatabase(t)
	d := open(t, u)
	if err := d.Migrate(context.Background(), repo+"/drizzle"); err != nil {
		t.Fatal(err)
	}
	return u, d
}

func drizzle(t *testing.T, args ...string) []byte {
	t.Helper()
	if _, err := exec.LookPath("bun"); err != nil {
		t.Skip("bun is not installed")
	}
	cmd := exec.Command("bun", append([]string{"backend/tools/db-drizzle.ts"}, args...)...)
	cmd.Dir = repo
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("drizzle %v: %v\n%s", args[1:], err, stderr.String())
	}
	return out
}
