package openfoodfacts

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestLookup(t *testing.T) {
	var answer http.HandlerFunc
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { answer(w, r) }))
	if err := outbound.Redirect(server.URL); err != nil {
		t.Fatal(err)
	}

	vectors.Replay(t, "refusals", func(args vectors.Args) (any, error) {
		var status int
		var body string
		var headers map[string]string
		args.Into(&status, &body, &headers)
		answer = func(w http.ResponseWriter, _ *http.Request) {
			for name, value := range headers {
				w.Header().Set(name, value)
			}
			w.WriteHeader(status)
			io.WriteString(w, body)
		}
		result := LookupProduct(context.Background(), "1234567890")
		out := js.NewObject("status", result.Status)
		switch result.Status {
		case "found":
			out.Set("product", result.Product)
		case "invalid":
			out.Set("issues", result.Issues)
		case "unavailable":
			out.Set("httpStatus", result.HTTPStatus).Set("retryAfterSeconds", result.RetryAfterSeconds)
		}
		return out, nil
	})

	server.Close()
	gone := LookupProduct(context.Background(), "1234567890")
	if gone.Status != "unavailable" || gone.HTTPStatus != nil || gone.Err == nil {
		t.Errorf("without a server: %+v", gone)
	}
	if _, err := FetchProduct(context.Background(), "1234567890"); err == nil {
		t.Error("fetched without a server")
	}
}
