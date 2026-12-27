package routes

import (
	"io"
	"net/http"
	"net/http/httptest"
	"runtime"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

type spaces struct{}

func (spaces) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = ' '
	}
	return len(p), nil
}

// A body without a Content-Length is not held beyond what the transport takes.
func TestChunkedBodyIsNotKept(t *testing.T) {
	s := newSession("u")
	router := &web.Router{}
	router.Handle("/x", web.Methods{POST: func(e *web.Event) (*web.Response, error) {
		response, _, err := s.handlePost(e)
		return response, err
	}})
	server := httptest.NewServer(&web.Server{Router: router, Origin: "http://x"})
	defer server.Close()
	request, _ := http.NewRequest(http.MethodPost, server.URL+"/x", io.LimitReader(spaces{}, 64<<20))
	request.Header.Set("Accept", "application/json, text/event-stream")
	request.Header.Set("Content-Type", "application/json")
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	runtime.ReadMemStats(&after)
	if response.StatusCode != 413 {
		t.Fatal(response.Status)
	}
	if used := (after.TotalAlloc - before.TotalAlloc) >> 20; used > 48 {
		t.Fatalf("%d MB allocated", used)
	}
}
