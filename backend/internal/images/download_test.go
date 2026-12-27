package images

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

type answerSpec struct {
	Status  int
	Headers map[string]string
	Body    string
}

func TestDownload(t *testing.T) {
	var routes map[string]answerSpec
	var sent []string
	var drop bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if drop {
			connection, _, _ := w.(http.Hijacker).Hijack()
			connection.Close()
			return
		}
		sent = append(sent, r.Header.Get("X-Parity-Host")+r.URL.String()+" "+r.Header.Get("Accept"))
		spec, ok := routes[r.URL.Path]
		if !ok {
			spec = routes["*"]
		}
		body, _ := base64.StdEncoding.DecodeString(spec.Body)
		// net/http would sniff a type of its own.
		w.Header()["Content-Type"] = nil
		for name, value := range spec.Headers {
			w.Header().Set(name, value)
		}
		w.WriteHeader(spec.Status)
		w.Write(body)
	}))
	defer server.Close()
	if err := outbound.Redirect(server.URL); err != nil {
		t.Fatal(err)
	}

	vectors.Replay(t, "download", func(args vectors.Args) (any, error) {
		var url string
		var limit int64
		args.Into(&url, &limit, &routes)
		sent = []string{}
		data, err := DownloadImage(context.Background(), url, limit)
		var refused *DownloadError
		if errors.As(err, &refused) {
			return js.NewObject("sent", sent, "error", refused.Message), nil
		}
		return js.NewObject("sent", sent, "image", base64.StdEncoding.EncodeToString(data)), err
	})

	drop = true
	_, err := DownloadImage(context.Background(), "https://example.com/a.png", 0)
	want := "Could not download the image: The socket connection was closed unexpectedly. " +
		"For more information, pass `verbose: true` in the second argument to fetch()"
	if err == nil || err.Error() != want {
		t.Errorf("dropped: %v", err)
	}
}
