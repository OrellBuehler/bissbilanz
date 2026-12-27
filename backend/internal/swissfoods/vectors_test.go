package swissfoods

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func reset() {
	client.Lock()
	defer client.Unlock()
	client.blockedUntil, client.failures = 0, 0
}

func recorded(r *Record) any {
	if r == nil {
		return nil
	}
	return js.NewObject("foodId", r.FoodID, "dbid", r.DBID, "name", r.Name, "category", r.Category,
		"generic", r.Generic, "nutrients", r.Nutrients)
}

func TestVectors(t *testing.T) {
	vectors.Replay(t, "normalize", func(args vectors.Args) (any, error) {
		var query string
		args.Into(&query)
		return NormalizeQuery(query), nil
	})

	vectors.Replay(t, "isQuery", func(args vectors.Args) (any, error) {
		var query string
		var length int
		args.Into(&query, &length)
		return IsQuery(query, length), nil
	})

	vectors.Replay(t, "rank", func(args vectors.Args) (any, error) {
		var query, name string
		args.Into(&query, &name)
		return NameRank(query, name), nil
	})

	vectors.Replay(t, "ranking", func(args vectors.Args) (any, error) {
		var query string
		var hits []Hit
		args.Into(&query, &hits)
		return RankHits(query, hits), nil
	})

	vectors.Replay(t, "detail", func(args vectors.Args) (any, error) {
		record, _ := parseDetail(args.Values()[0])
		return recorded(record), nil
	})
}

func TestClient(t *testing.T) {
	app.Start(&config.Config{SwissFoodsEnabled: true}, nil)
	var status int
	var answer, path string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, path, _ = strings.Cut(r.URL.String(), "/BLV-api")
		if r.Header.Get("Accept") != "application/json" || r.Header.Get("User-Agent") != userAgent {
			t.Errorf("headers %v", r.Header)
		}
		w.WriteHeader(status)
		io.WriteString(w, answer)
	}))
	defer server.Close()
	if err := outbound.Redirect(server.URL); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	vectors.Replay(t, "client", func(args vectors.Args) (any, error) {
		var operation string
		args.Into(&operation, &status, &answer)
		reset()
		path = ""
		var result any
		var err error
		switch operation {
		case "list":
			result, err = ListFoods(ctx, "ei & co", "de")
		case "detail":
			var record *Record
			record, err = FoodDetail(ctx, 290, "en")
			result = recorded(record)
		case "version":
			result, err = DBVersion(ctx)
		case "dbid":
			id, known, failed := DBIDForFood(ctx, 290)
			if known {
				result = id
			}
			err = failed
		}
		if err != nil {
			return js.NewObject("path", path, "error", err.Error()), nil
		}
		return js.NewObject("path", path, "result", result), nil
	})

	// A failure keeps the client quiet for a while.
	reset()
	status, answer, path = 503, "", ""
	if _, err := DBVersion(ctx); !IsFailure(err) {
		t.Fatal(err)
	}
	path = ""
	if _, err := DBVersion(ctx); !IsFailure(err) || path != "" {
		t.Errorf("asked during the cooldown: %v %q", err, path)
	}

	reset()
	aborted, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := DBVersion(aborted); err != context.Canceled || blocked() {
		t.Errorf("aborted: %v", err)
	}
	server.Close()
	if _, err := DBVersion(ctx); !IsFailure(err) || !blocked() {
		t.Errorf("without a server: %v", err)
	}
}
