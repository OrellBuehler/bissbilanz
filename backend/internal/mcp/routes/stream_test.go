package routes

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type recorder struct{ *httptest.ResponseRecorder }

func (r recorder) Flush() error { return nil }

func TestKeepAlive(t *testing.T) {
	defer func(d time.Duration) { keepAlive = d }(keepAlive)
	keepAlive = 5 * time.Millisecond
	s := newStream()
	time.AfterFunc(40*time.Millisecond, func() { s.write("data", true) })
	w := httptest.NewRecorder()
	if err := s.serve(context.Background(), recorder{w}); err != nil {
		t.Fatal(err)
	}
	body := w.Body.String()
	if !strings.HasPrefix(body, ": keepalive\n\n") || !strings.HasSuffix(body, "data") {
		t.Fatalf("%q", body)
	}
}
