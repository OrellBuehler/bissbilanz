package web

import (
	"context"
	"io"
	"net/http"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const bytesType = "application/octet-stream"

// Response is what a handler answers with. With a Stream the Body is unused.
type Response struct {
	Status int
	Header http.Header
	Body   []byte
	Stream func(ctx context.Context, w Flusher) error
}

// Flusher is where a stream writes; Flush sends what was written so far.
type Flusher interface {
	io.Writer
	Flush() error
}

func (r *Response) Set(name, value string) *Response {
	r.Header.Set(name, value)
	return r
}

// JSON is json(data).
func JSON(v any) *Response { return JSONStatus(http.StatusOK, v) }

// JSONStatus is json(data, { status }).
func JSONStatus(status int, v any) *Response { return RawJSON(status, js.AppendJSON(nil, v)) }

// RawJSON answers with a body that is JSON already.
func RawJSON(status int, body []byte) *Response {
	return &Response{Status: status, Header: http.Header{"Content-Type": {"application/json"}}, Body: body}
}

// KitJSON is Response.json(data), whose content type names a charset.
func KitJSON(status int, v any) *Response {
	return JSONStatus(status, v).Set("Content-Type", "application/json;charset=utf-8")
}

// Text is new Response(string).
func Text(status int, body string) *Response {
	return &Response{Status: status, Header: http.Header{"Content-Type": {"text/plain;charset=utf-8"}}, Body: []byte(js.ValidUTF8(body))}
}

// KitText is SvelteKit's text(), which sends bytes without naming their type.
func KitText(status int, body string) *Response {
	return Text(status, body).Set("Content-Type", bytesType)
}

// Bytes is new Response(bytes, { headers: { 'content-type': contentType } }).
func Bytes(status int, contentType string, body []byte) *Response {
	r := Empty(status)
	r.Body = body
	r.Header.Set("Content-Type", contentType)
	return r
}

// Empty is new Response(null, { status }).
func Empty(status int) *Response { return &Response{Status: status, Header: http.Header{}} }

// NoContent is new Response(null, { status: 204 }).
func NoContent() *Response { return Empty(http.StatusNoContent) }

// Redirection is the answer to a thrown redirect(status, location).
func Redirection(status int, location string) *Response {
	return Empty(status).Set("Location", location)
}

func latin1(s string) string {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			var b strings.Builder
			for i := 0; i < len(s); i++ {
				b.WriteRune(rune(s[i]))
			}
			return b.String()
		}
	}
	return s
}

// NotReplayable marks an answer that a retry must get anew: a rejection that
// depends on the current state and changed nothing. It never reaches the client.
const NotReplayable = "X-Not-Replayable"

// Once marks the response NotReplayable.
func (r *Response) Once() *Response { return r.Set(NotReplayable, "true") }
