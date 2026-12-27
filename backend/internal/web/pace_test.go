package web

import (
	"bufio"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestStalledClientIsDropped(t *testing.T) {
	r := &Router{}
	r.Handle("/read", Methods{POST: func(e *Event) (*Response, error) {
		if _, err := e.Bytes(); err != nil {
			return Text(400, "unreadable"), nil
		}
		return Text(200, "read"), nil
	}})
	r.Handle("/ignore", Methods{POST: func(e *Event) (*Response, error) { return Text(401, "no"), nil }})
	server := httptest.NewServer(&Server{Router: r, Origin: "http://x", BodyLimit: 1000, Idle: 200 * time.Millisecond})
	defer server.Close()

	for _, c := range []struct{ path, body, want string }{
		{"/read", "{", ""},
		{"/ignore", "", "HTTP/1.1 401 Unauthorized"},
		{"/read", strings.Repeat("x", 100), "HTTP/1.1 200 OK"},
	} {
		conn, err := net.Dial("tcp", strings.TrimPrefix(server.URL, "http://"))
		if err != nil {
			t.Fatal(err)
		}
		started := time.Now()
		if _, err := io.WriteString(conn, "POST "+c.path+" HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n"+c.body); err != nil {
			t.Fatal(err)
		}
		if len(c.body) == 100 {
			// A connection that is not stalled stays open for the next request.
			_ = conn.SetReadDeadline(time.Now().Add(100 * time.Millisecond))
		} else {
			_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		}
		answer, err := io.ReadAll(conn)
		line, _ := bufio.NewReader(strings.NewReader(string(answer))).ReadString('\n')
		if got := strings.TrimSpace(line); got != c.want {
			t.Errorf("%s: got %q, want %q", c.path, got, c.want)
		}
		if len(c.body) < 100 && (err != nil || time.Since(started) > time.Second) {
			t.Errorf("%s: not dropped after %v (%v)", c.path, time.Since(started), err)
		}
		conn.Close()
	}
}

func TestAnswersWithoutReadingTheBody(t *testing.T) {
	r := &Router{}
	r.Handle("/ignore", Methods{POST: func(e *Event) (*Response, error) { return Text(401, "no"), nil }})
	server := httptest.NewServer(&Server{Router: r, Origin: "http://x", BodyLimit: 1 << 30, Idle: time.Second})
	defer server.Close()
	for range 30 {
		response, err := http.Post(server.URL+"/ignore", "text/plain", strings.NewReader(strings.Repeat("x", 600_000)))
		if err != nil {
			t.Fatal(err)
		}
		if response.Body.Close(); response.StatusCode != 401 {
			t.Errorf("got %d", response.StatusCode)
		}
	}
}
