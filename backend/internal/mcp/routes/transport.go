package routes

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp/protocol"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const (
	maxBody  = 4 * 1024 * 1024
	maxBatch = 100
)

// session is one transport with the server connected to it.
type session struct {
	id, userID string
	// lastActivity is guarded by the store.
	lastActivity int64

	mu                  sync.Mutex
	initialized, closed bool
	// streams holds the open answers to POSTs, by stream id.
	streams    map[string]*stream
	standalone *stream
	// requests names the stream of each request id still owed an answer, and
	// answered marks those whose answer is out.
	requests map[string]string
	answered map[string]bool
	// running are the requests a cancellation can still reach.
	running map[string]*flight
}

type flight struct{ cancelled bool }

func newSession(userID string) *session {
	return &session{
		id: auth.NewUUID(), userID: userID,
		streams: map[string]*stream{}, requests: map[string]string{},
		answered: map[string]bool{}, running: map[string]*flight{},
	}
}

// close is transport.close().
func (s *session) close() {
	s.mu.Lock()
	if !s.closed {
		s.closed = true
		for _, st := range s.streams {
			st.close()
		}
		if s.standalone != nil {
			s.standalone.close()
		}
		s.streams, s.standalone = map[string]*stream{}, nil
		clear(s.answered)
		for _, f := range s.running {
			f.cancelled = true
		}
		clear(s.running)
	}
	s.mu.Unlock()
	sessions.remove(s.id)
}

func transportError(status, code int, message string) (*web.Response, string) {
	return web.JSONStatus(status, js.NewObject("jsonrpc", "2.0", "error", js.NewObject("code", code, "message", message), "id", nil)), message
}

func sessionGone() (*web.Response, string) { return transportError(404, -32001, "Session not found") }

func methodNotAllowed() (*web.Response, string) {
	response, message := transportError(405, -32000, "Method not allowed.")
	response.Header = http.Header{"Allow": {"GET, POST, DELETE"}, "Content-Type": {"application/json"}}
	return response, message
}

func (s *session) isClosed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closed
}

// validate is validateSession and validateProtocolVersion.
func (s *session) validate(e *web.Event) (*web.Response, string) {
	s.mu.Lock()
	initialized := s.initialized
	s.mu.Unlock()
	if !initialized {
		return transportError(400, -32000, "Bad Request: Server not initialized")
	}
	if version, ok := e.LookupHeader("Mcp-Protocol-Version"); ok && !slices.Contains(protocol.Versions, version) {
		return transportError(400, -32000, "Bad Request: Unsupported protocol version: "+version+
			" (supported versions: "+strings.Join(protocol.Versions, ", ")+")")
	}
	return nil, ""
}

func (s *session) handlePost(e *web.Event) (*web.Response, string, error) {
	refuse := func(status, code int, message string) (*web.Response, string, error) {
		response, message := transportError(status, code, message)
		return response, message, nil
	}
	gone := func() (*web.Response, string, error) { return refuse(404, -32001, "Session not found") }
	if s.isClosed() {
		return gone()
	}
	accept := e.Header("Accept")
	if !strings.Contains(accept, "application/json") || !strings.Contains(accept, "text/event-stream") {
		return refuse(406, -32000, "Not Acceptable: Client must accept both application/json and text/event-stream")
	}
	if !isJSONContentType(e.Header("Content-Type")) {
		return refuse(415, -32000, "Unsupported Media Type: Content-Type must be application/json")
	}
	tooLarge := func() (*web.Response, string, error) {
		return refuse(413, -32000, fmt.Sprintf("Payload Too Large: Request body must not exceed %d bytes", maxBody))
	}
	if js.ParseNumber(e.Header("Content-Length")) > maxBody {
		return tooLarge()
	}
	reader := e.Body()
	body, err := io.ReadAll(io.LimitReader(reader, maxBody+1))
	if len(body) > maxBody {
		// The rest is taken but not kept.
		if _, err := io.Copy(io.Discard, reader); e.TooLarge() {
			return nil, "", err
		}
		return tooLarge()
	}
	var raw any
	if err == nil {
		raw, err = js.Parse(body)
	}
	if err != nil {
		if e.TooLarge() {
			return nil, "", err
		}
		return refuse(400, -32700, "Parse error: Invalid JSON")
	}
	list, batch := raw.([]any)
	if !batch {
		list = []any{raw}
	}
	if len(list) > maxBatch {
		return refuse(400, -32600, fmt.Sprintf("Invalid Request: Batch must not exceed %d messages", maxBatch))
	}
	messages := make([]protocol.Message, len(list))
	initializes, requests := false, false
	for i, item := range list {
		m, ok := protocol.Parse(item)
		if !ok {
			return refuse(400, -32700, "Parse error: Invalid JSON-RPC message")
		}
		messages[i] = m
		initializes = initializes || protocol.IsInitialize(item)
		requests = requests || m.Kind == protocol.Request
	}
	if s.isClosed() {
		return gone()
	}
	if initializes {
		s.mu.Lock()
		again := s.initialized
		s.mu.Unlock()
		if again {
			return refuse(400, -32600, "Invalid Request: Server already initialized")
		}
		if len(messages) > 1 {
			return refuse(400, -32600, "Invalid Request: Only one initialization request is allowed")
		}
		s.mu.Lock()
		s.initialized = true
		s.mu.Unlock()
		sessions.add(s)
	} else if response, message := s.validate(e); response != nil {
		return response, message, nil
	}
	if s.isClosed() {
		return gone()
	}

	if !requests {
		for _, m := range messages {
			s.notify(m)
		}
		return web.Empty(202), "", nil
	}
	st := newStream()
	streamID := auth.NewUUID()
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return gone()
	}
	for _, m := range messages {
		if m.Kind == protocol.Request {
			s.streams[streamID] = st
			s.requests[idKey(m.ID)] = streamID
		}
	}
	s.mu.Unlock()
	// A handler finishes even when the client has left.
	s.dispatch(context.WithoutCancel(e.Ctx()), messages)

	response := s.stream(st, func() {
		if s.streams[streamID] == st {
			delete(s.streams, streamID)
		}
	})
	return response, "", nil
}

// idKey tells the ids 1 and "1" apart, as the keys of a Map.
func idKey(id any) string {
	if f, ok := id.(float64); ok {
		return "n" + js.NumberString(f)
	}
	s, _ := id.(string)
	return "s" + s
}

// notify handles a message that asks for no answer. Only cancellations do anything.
func (s *session) notify(m protocol.Message) {
	if m.Kind != protocol.Notification {
		return
	}
	if id, ok := protocol.Cancels(m); ok {
		s.mu.Lock()
		if f := s.running[idKey(id)]; f != nil {
			f.cancelled = true
		}
		s.mu.Unlock()
	}
}

// dispatch answers the requests of a body. The SDK starts them all before it
// answers any but an unknown method, so a cancellation in the same body reaches
// every one of them, and the answers that need no handler go out by the number
// of steps they take.
func (s *session) dispatch(ctx context.Context, messages []protocol.Message) {
	type pending struct {
		key    string
		flight *flight
		answer mcp.Answer
	}
	var ready, running []pending
	for _, m := range messages {
		if m.Kind != protocol.Request {
			continue
		}
		p := pending{key: idKey(m.ID), answer: mcp.Prepare(ctx, s.userID, m)}
		if p.answer.Run == nil && p.answer.Order == 0 {
			s.send(p.key, p.answer.Response)
			continue
		}
		p.flight = &flight{}
		s.mu.Lock()
		s.running[p.key] = p.flight
		s.mu.Unlock()
		if p.answer.Run == nil {
			ready = append(ready, p)
		} else {
			running = append(running, p)
		}
	}
	for _, m := range messages {
		s.notify(m)
	}
	finish := func(p pending, response *js.Object) {
		s.mu.Lock()
		cancelled := p.flight.cancelled
		if s.running[p.key] == p.flight {
			delete(s.running, p.key)
		}
		s.mu.Unlock()
		if !cancelled {
			s.send(p.key, response)
		}
	}
	slices.SortStableFunc(ready, func(a, b pending) int { return cmp.Compare(a.answer.Order, b.answer.Order) })
	for _, p := range ready {
		finish(p, p.answer.Response)
	}
	for _, p := range running {
		report.Go("mcp-request", func() { finish(p, p.answer.Run()) })
	}
}

// send is transport.send() of a response: it writes it to the stream of its
// request, and ends the stream once every request of it is answered.
func (s *session) send(key string, response *js.Object) {
	s.mu.Lock()
	defer s.mu.Unlock()
	streamID, ok := s.requests[key]
	if !ok {
		return
	}
	s.answered[key] = true
	var related []string
	complete := true
	for other, id := range s.requests {
		if id == streamID {
			complete = complete && s.answered[other]
			related = append(related, other)
		}
	}
	if st := s.streams[streamID]; st != nil {
		st.write("event: message\ndata: "+string(js.Stringify(response))+"\n\n", complete)
		if complete {
			delete(s.streams, streamID)
		}
	}
	if complete {
		for _, other := range related {
			delete(s.requests, other)
			delete(s.answered, other)
		}
	}
}

// stream is the response that carries st; dropped runs, locked, when the client
// leaves before it is closed.
func (s *session) stream(st *stream, dropped func()) *web.Response {
	return &web.Response{
		Status: 200,
		Header: http.Header{
			"Content-Type":   {"text/event-stream"},
			"Cache-Control":  {"no-cache, no-transform"},
			"Connection":     {"keep-alive"},
			"Mcp-Session-Id": {s.id},
		},
		Stream: func(ctx context.Context, w web.Flusher) error {
			err := st.serve(ctx, w)
			if ctx.Err() != nil || err != nil {
				s.mu.Lock()
				dropped()
				s.mu.Unlock()
			}
			return err
		},
	}
}

func (s *session) handleGet(e *web.Event) (*web.Response, string) {
	if s.isClosed() {
		return sessionGone()
	}
	if !strings.Contains(e.Header("Accept"), "text/event-stream") {
		return transportError(406, -32000, "Not Acceptable: Client must accept text/event-stream")
	}
	if response, message := s.validate(e); response != nil {
		return response, message
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return sessionGone()
	}
	if s.standalone != nil {
		return transportError(409, -32000, "Conflict: Only one SSE stream is allowed per session")
	}
	st := newStream()
	s.standalone = st
	return s.stream(st, func() {
		if s.standalone == st {
			s.standalone = nil
		}
	}), ""
}

func (s *session) handleDelete(e *web.Event) (*web.Response, string) {
	if s.isClosed() {
		return sessionGone()
	}
	if response, message := s.validate(e); response != nil {
		return response, message
	}
	s.close()
	return web.Empty(200), ""
}
