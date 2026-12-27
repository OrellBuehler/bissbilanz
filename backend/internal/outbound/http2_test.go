package outbound

import (
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestHTTP2(t *testing.T) {
	protocols := &http.Protocols{}
	protocols.SetUnencryptedHTTP2(true)
	release := make(chan struct{})
	server := &http.Server{Protocols: protocols, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/slow" {
			select {
			case <-release:
			case <-r.Context().Done():
			}
			return
		}
		body, _ := io.ReadAll(r.Body)
		for _, name := range []string{"User-Agent", "Accept-Encoding", "Content-Length"} {
			if v := r.Header.Get(name); v != "" {
				t.Errorf("%s sent: %q", name, v)
			}
		}
		if r.ProtoMajor != 2 || r.Header.Get("X-Parity-Host") != "api.example" || r.Header.Get("apns-priority") != "5" {
			t.Errorf("request: %s %v", r.Proto, r.Header)
		}
		w.WriteHeader(410)
		w.Write(body)
	})}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go server.Serve(listener)
	defer server.Close()
	if err := RedirectHTTP2("http://" + listener.Addr().String()); err != nil {
		t.Fatal(err)
	}
	defer func() { upstreamH2 = nil }()

	client := &HTTP2{Timeout: 200 * time.Millisecond, Idle: time.Minute}
	post := func(path string) (int, string, error) {
		status, body, err := client.Post("https://api.example", path, map[string]string{"apns-priority": "5"}, "hello")
		return status, string(body), err
	}
	if status, body, err := post("/x"); status != 410 || body != "hello" || err != nil {
		t.Fatalf("%d %q %v", status, body, err)
	}
	first := client.conns["https://api.example"]
	if _, _, err := post("/slow"); err != errTimedOut {
		t.Fatalf("timeout: %v", err)
	}
	close(release)
	if first.ctx.Err() == nil || client.conns["https://api.example"] != nil {
		t.Fatal("the connection that timed out is kept")
	}
	if status, _, err := post("/x"); status != 410 || err != nil {
		t.Fatalf("after the timeout: %d %v", status, err)
	}
}
