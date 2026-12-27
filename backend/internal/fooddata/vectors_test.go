package fooddata

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "food", func(args vectors.Args) (any, error) {
		r, issues := parseRecord(args.Values()[0], "")
		if issues != nil {
			t.Fatal(issues)
		}
		return toFood(r), nil
	})

	vectors.Replay(t, "scale", func(args vectors.Args) (any, error) {
		values := args.Values()
		o := values[0].(*js.Object)
		return ScaleNutrients(&Food{Nutrients: field(o, "nutrients").(*js.Object)}, values[1].(float64)), nil
	})

	vectors.Replay(t, "compare", func(args vectors.Args) (any, error) {
		var record struct {
			Per100g Macros `json:"per100g"`
		}
		var food ServingMacros
		var scale float64
		args.Into(&record, &food, &scale)
		return Compare(record.Per100g, food, scale), nil
	})

	vectors.Replay(t, "convert", func(args vectors.Args) (any, error) {
		var amount float64
		var from, to string
		args.Into(&amount, &from, &to)
		if value, ok := ConvertAmount(amount, from, to); ok {
			return value, nil
		}
		return nil, nil
	})

	vectors.Replay(t, "plain", func(args vectors.Args) (any, error) {
		var query string
		args.Into(&query)
		return PlainQuery(query), nil
	})
}

func TestLookups(t *testing.T) {
	app.Start(&config.Config{FDCAPIKey: "test-key"}, nil)
	var status int
	var answer string
	var sent *js.Object
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("X-Api-Key") != "test-key" || r.Header.Get("Accept") != "application/json" ||
			(len(body) > 0) != (r.Header.Get("Content-Type") == "application/json") {
			t.Errorf("headers %v", r.Header)
		}
		sent = js.NewObject("url", "https://"+r.Header.Get("X-Parity-Host")+r.URL.String(),
			"method", r.Method, "body", string(body))
		w.WriteHeader(status)
		io.WriteString(w, answer)
	}))
	defer server.Close()
	if err := outbound.Redirect(server.URL); err != nil {
		t.Fatal(err)
	}

	vectors.Replay(t, "lookups", func(args vectors.Args) (any, error) {
		values := args.Values()
		status, answer, sent = int(values[2].(float64)), values[3].(string), nil
		var result any
		var err error
		if values[0] == "search" {
			result, err = SearchFoods(context.Background(), "vectors", values[1].(string))
		} else {
			result, err = GetFood(context.Background(), "vectors", values[1].(float64))
		}
		var database *DatabaseError
		if errors.As(err, &database) {
			return js.NewObject("sent", sent, "error", database.Message), nil
		}
		return js.NewObject("sent", sent, "result", result), err
	})

	aborted, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := SearchFoods(aborted, "vectors", "aborted"); !errors.Is(err, context.Canceled) {
		t.Errorf("aborted: %v", err)
	}

	// 60 requests an hour and user
	status, answer = 200, `{}`
	var last error
	for i := range 61 {
		_, last = SearchFoods(context.Background(), "busy", "q"+js.NumberString(float64(i)))
		if i < 60 && last != nil {
			t.Fatal(i, last)
		}
	}
	if last == nil || last.Error() != "Too many nutrient database lookups for now. Use another source." {
		t.Errorf("61st: %v", last)
	}

	server.Close()
	if _, err := SearchFoods(context.Background(), "gone", "gone"); err == nil || err.Error() != unavailable {
		t.Errorf("without a server: %v", err)
	}
	app.Start(&config.Config{}, nil)
	if _, err := SearchFoods(context.Background(), "u", "unconfigured"); Configured() || err == nil ||
		err.Error() != "The nutrient database is not configured." {
		t.Errorf("unconfigured: %v", err)
	}
}
