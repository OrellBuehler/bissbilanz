package swissfoods

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// emptyCache starts the package on an empty database with the table of cached
// records.
func emptyCache(t *testing.T) {
	t.Helper()
	address := os.Getenv("PARITY_DATABASE_URL")
	if address == "" {
		address = "postgres://parity:parity@localhost:55432/parity"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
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
	admin := open(address)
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
	u, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	database := open(u.String())
	if _, err := db.Exec(ctx, database, db.Raw("create table swiss_foods (food_id int, lang text, dbid int, name text, category text, generic bool, nutrients jsonb, db_version text, fetched_at timestamptz)")); err != nil {
		t.Fatal(err)
	}
	app.Start(&config.Config{SwissFoodsEnabled: true}, database)
	t.Cleanup(func() { app.Start(nil, nil) })
}

// Once the server's own budget is used up, no further record is asked for, so
// the user's budget is charged only for the two already taken off the queue.
func TestRecordsStopWhenTheServerIsOverItsBudget(t *testing.T) {
	emptyCache(t)
	// Later tests need the server's budget again: a day later it starts anew.
	t.Cleanup(func() {
		clock.Shift(24 * time.Hour)
		defer clock.Shift(0)
		if err := api.RateLimit("swiss-food-api", globalRequestsPerHour, hour); err != nil {
			t.Error(err)
		}
	})
	for api.RateLimit("swiss-food-api", globalRequestsPerHour, hour) == nil {
	}
	hits := make([]Hit, 10)
	for i := range hits {
		hits[i] = Hit{FoodID: float64(i + 1), DBID: float64(i + 1), Name: "x"}
	}
	user := fmt.Sprint(time.Now().UnixNano())
	result, err := Records(context.Background(), hits, "de", Options{UserID: user, Budget: NoBudget})
	if err != nil || !result.Unavailable || len(result.Foods) != 0 {
		t.Fatalf("%v %+v", err, result)
	}
	// Each worker may take one more before the first refusal is in.
	if err := api.RateLimit("swiss-foods:"+user, 5, hour); err != nil {
		t.Error("more records were charged to the user than were asked for")
	}
}
