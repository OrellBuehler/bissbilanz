package claude

import (
	"context"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
)

// answering writes sent to every connection, waits and closes it.
func answering(t *testing.T, sent string, open time.Duration) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				_, _ = conn.Read(make([]byte, 64<<10))
				_, _ = io.WriteString(conn, sent)
				time.Sleep(open)
			}()
		}
	}()
	if err := outbound.Redirect("http://" + listener.Addr().String()); err != nil {
		t.Fatal(err)
	}
}

func TestBrokenAnswers(t *testing.T) {
	const (
		stream  = "HTTP/1.1 200 X\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n"
		ping    = "16\r\nevent: ping\ndata: {}\n\n\r\n"
		whole   = "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n"
		refused = "HTTP/1.1 529 X\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n"
		cut     = 20 * time.Millisecond
		stalled = 2 * time.Second
	)
	for _, c := range []struct {
		name, sent string
		streams    bool
		open       time.Duration
		kind       string
		began      bool
	}{
		{"a stream without an answer", "", true, cut, KindConnection, false},
		{"a stream cut after its headers", stream, true, cut, KindConnection, true},
		{"a stream cut between two events", stream + ping, true, cut, KindConnection, true},
		{"a stream cut inside a chunk", stream + "fff\r\nevent: ping\n", true, cut, KindConnection, true},
		{"a stream that ends early", stream + ping + "0\r\n\r\n", true, cut, KindOther, true},
		{"a refused stream that stalls", refused, true, stalled, KindServer, true},
		{"no answer", "", false, cut, KindConnection, false},
		{"an answer cut after its headers", whole, false, cut, KindConnection, false},
		{"an answer cut in the middle", whole + `{"id":`, false, cut, KindConnection, false},
		{"an answer that stalls", whole + `{"id":`, false, stalled, KindTimeout, false},
		{"a refusal cut in the middle", refused + `{"type":`, false, cut, KindServer, false},
		{"a refusal that stalls", refused + `{"type":`, false, stalled, KindServer, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			answering(t, c.sent, c.open)
			client := newSDKClient("", "key", "")
			client.timeout = 300 * time.Millisecond
			began := false
			var err error
			if c.streams {
				_, _, _, err = client.stream(context.Background(), js.NewObject(), Handlers{OnActivity: func() { began = true }})
			} else {
				_, _, err = client.create(context.Background(), js.NewObject())
			}
			var mapped *APIError
			if !errors.As(MapSDKError(err), &mapped) || mapped.Kind != c.kind {
				t.Errorf("got %v from %v, want %s", mapped, err, c.kind)
			}
			if began != c.began {
				t.Errorf("began %v, want %v", began, c.began)
			}
		})
	}
}

func TestStreamOutlivesTheRequestTimeout(t *testing.T) {
	answering(t, "HTTP/1.1 200 X\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n", 300*time.Millisecond)
	client := newSDKClient("", "key", "")
	client.timeout = 100 * time.Millisecond
	started := time.Now()
	_, _, _, err := client.stream(context.Background(), js.NewObject(), Handlers{})
	if err == nil || strings.Contains(err.Error(), "timed out") || time.Since(started) < 250*time.Millisecond {
		t.Errorf("ended after %v with %v", time.Since(started), err)
	}
}

func TestAbortWhileTheAnswerArrives(t *testing.T) {
	answering(t, "HTTP/1.1 200 X\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n{", 2*time.Second)
	signal, abort := context.WithCancel(context.Background())
	time.AfterFunc(50*time.Millisecond, abort)
	_, _, err := newSDKClient("", "key", "").create(signal, js.NewObject())
	if !errors.Is(err, context.Canceled) || MapSDKError(err) != nil {
		t.Errorf("got %v", err)
	}
}
