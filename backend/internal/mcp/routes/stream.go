package routes

import (
	"context"
	"io"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// wholeBody is the most Bun sends with a Content-Length instead of in chunks,
// when the stream is already over at its first write.
const wholeBody = 255

// keepAlive is how often an idle stream gets a comment.
var keepAlive = 15 * time.Second

// stream holds what was written to an event stream until its connection takes
// it. Like Bun, it sends nothing, not even the headers, before the first piece.
type stream struct {
	mu     sync.Mutex
	buffer []byte
	closed bool
	wake   chan struct{}
}

func newStream() *stream { return &stream{wake: make(chan struct{}, 1)} }

func (s *stream) signal() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// write appends text, and with end closes the stream in the same step.
func (s *stream) write(text string, end bool) {
	s.mu.Lock()
	if !s.closed {
		s.buffer = append(s.buffer, text...)
		s.closed = end
	}
	s.mu.Unlock()
	s.signal()
}

func (s *stream) close() {
	s.mu.Lock()
	s.closed = true
	s.mu.Unlock()
	s.signal()
}

func (s *stream) take() ([]byte, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	data := s.buffer
	s.buffer = nil
	return data, s.closed
}

// serve writes to the client until the stream is closed or the client is gone.
func (s *stream) serve(ctx context.Context, w web.Flusher) error {
	ticker := time.NewTicker(keepAlive)
	defer ticker.Stop()
	for first := true; ; {
		data, closed := s.take()
		if first && closed && len(data) <= wholeBody {
			// Unflushed, net/http sends it with its length.
			_, err := w.Write(data)
			return err
		}
		if len(data) > 0 {
			first = false
			if _, err := w.Write(data); err != nil {
				return err
			}
			if err := w.Flush(); err != nil {
				return err
			}
		}
		if closed {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-s.wake:
		case <-ticker.C:
			first = false
			if _, err := io.WriteString(w, ": keepalive\n\n"); err != nil {
				return err
			}
			if err := w.Flush(); err != nil {
				return err
			}
		}
	}
}
