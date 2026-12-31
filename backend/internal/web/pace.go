package web

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"
)

// pacedWriter gives the client a fresh span of time for every piece it takes,
// so a slow client finishes and a stalled one is dropped.
type pacedWriter struct {
	http.ResponseWriter
	c    *http.ResponseController
	idle time.Duration
	body *pacedBody
}

const writeSize = 64 << 10

// pace makes the connection follow s.Idle, as Bun's idleTimeout does. Where a
// deadline cannot be set the connection is gone, and the next read or write says so.
func (s *Server) pace(raw http.ResponseWriter, r *http.Request) *pacedWriter {
	w := &pacedWriter{ResponseWriter: raw, c: http.NewResponseController(raw), idle: s.Idle}
	if s.Idle <= 0 {
		w.idle = 1 << 62
	}
	if r.ProtoMajor == 1 && r.Body != http.NoBody {
		// Without it an answer waits until the body it does not need has come in.
		_ = w.c.EnableFullDuplex()
	}
	if r.Body != http.NoBody {
		w.body = &pacedBody{ReadCloser: r.Body, w: w}
		r.Body = w.body
	}
	return w
}

func (w *pacedWriter) Write(p []byte) (int, error) {
	written := 0
	for {
		piece := p[written:min(len(p), written+writeSize)]
		_ = w.c.SetWriteDeadline(time.Now().Add(w.idle))
		n, err := w.ResponseWriter.Write(piece)
		if written += n; err != nil || written == len(p) {
			return written, err
		}
	}
}

func (w *pacedWriter) WriteHeader(status int) {
	until := time.Now().Add(w.idle)
	_ = w.c.SetWriteDeadline(until)
	if w.body != nil && !w.body.ended {
		// The server skips the rest of the body after the answer.
		_ = w.c.SetReadDeadline(until)
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *pacedWriter) FlushError() error {
	_ = w.c.SetWriteDeadline(time.Now().Add(w.idle))
	return w.c.Flush()
}

func (w *pacedWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// streamWriter is a pacedWriter as a Flusher.
type streamWriter struct{ *pacedWriter }

func (w streamWriter) Flush() error { return w.FlushError() }

type pacedBody struct {
	io.ReadCloser
	w              *pacedWriter
	ended, stalled bool
}

func (b *pacedBody) Read(p []byte) (int, error) {
	_ = b.w.c.SetReadDeadline(time.Now().Add(b.w.idle))
	n, err := b.ReadCloser.Read(p)
	if err != nil {
		b.ended, b.stalled = true, errors.Is(err, os.ErrDeadlineExceeded)
		if !b.stalled {
			// The server keeps reading to notice when the client leaves.
			_ = b.w.c.SetReadDeadline(time.Time{})
		}
	}
	return n, err
}

// ShutdownTimeout reads SHUTDOWN_TIMEOUT, 30 seconds without it.
func ShutdownTimeout(lookup func(string) (string, bool)) (time.Duration, error) {
	v, ok := lookup("SHUTDOWN_TIMEOUT")
	if !ok {
		return 30 * time.Second, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || !wholeNumber.MatchString(v) {
		return 0, fmt.Errorf("invalid value for environment variable SHUTDOWN_TIMEOUT: %q (expected a non-negative integer)", v)
	}
	return time.Duration(n) * time.Second, nil
}
