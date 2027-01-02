package claude

import (
	"context"
	"io"
	"math"
	"net/http"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Handlers are what a caller of a stream hears. OnActivity is called when the
// response begins and for any bytes of it, pings included.
type Handlers struct {
	OnText     func(delta string)
	OnBlock    func(block any)
	OnActivity func()
}

// messageStream is MessageStream of the SDK: the message the events add up to.
type messageStream struct {
	handlers Handlers
	// billed is the usage of the last message_delta, where OpenRouter puts the
	// cost.
	billed any

	snapshot *js.Object
	final    *js.Object
	// buffers holds the input of the tool calls still arriving.
	buffers map[*js.Object]string
}

// pendingInput marks the input of a block whose JSON has not been read yet.
type pendingInput struct{}

func (s *messageStream) content() ([]any, bool) {
	list, ok := s.snapshot.Get("content").([]any)
	return list, ok
}

func (s *messageStream) materialize(block any) error {
	o, ok := block.(*js.Object)
	if !ok {
		return nil
	}
	if _, pending := o.Get("input").(pendingInput); !pending {
		return nil
	}
	var input any = js.NewObject()
	if buffer := s.buffers[o]; buffer != "" {
		parsed, err := partialParse(buffer)
		if err != nil {
			return &sdkError{class: errSDK, cause: err}
		}
		input = parsed
	}
	o.Set("input", input)
	delete(s.buffers, o)
	return nil
}

// index is the position a content block event names, if the list has it.
func index(v any, n int) (int, bool) {
	f, ok := v.(float64)
	if !ok || f != math.Trunc(f) || f < 0 || f >= float64(n) {
		return 0, false
	}
	return int(f), true
}

// jsText is a value appended to a string.
func jsText(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return js.NumberString(x)
	case bool:
		if x {
			return "true"
		}
		return "false"
	case nil:
		return "null"
	case js.Undefined:
		return "undefined"
	case []any:
		out := ""
		for i, item := range x {
			if i > 0 {
				out += ","
			}
			if !js.IsNullish(item) {
				out += jsText(item)
			}
		}
		return out
	}
	return "[object Object]"
}

func spread(v any) *js.Object {
	if o, ok := v.(*js.Object); ok {
		return o.Clone()
	}
	return js.NewObject()
}

func (s *messageStream) delta(event *js.Object) error {
	content, ok := s.content()
	if !ok {
		return &sdkError{class: errSDK, cause: errTypeError}
	}
	delta, ok := event.Get("delta").(*js.Object)
	if !ok {
		return &sdkError{class: errSDK, cause: errTypeError}
	}
	i, ok := index(event.Get("index"), len(content))
	if !ok {
		return nil
	}
	block, ok := content[i].(*js.Object)
	if !ok {
		return nil
	}
	kind := str(block.Get("type"))
	switch str(delta.Get("type")) {
	case "text_delta":
		if kind == "text" {
			next := block.Clone()
			text := next.Get("text")
			if js.IsUndefined(text) || text == nil || text == "" || text == false || text == 0.0 {
				text = ""
			}
			content[i] = next.Set("text", jsText(text)+jsText(delta.Get("text")))
		}
	case "citations_delta":
		if kind == "text" {
			list, _ := block.Get("citations").([]any)
			content[i] = block.Clone().Set("citations", append(slices.Clip(list), delta.Get("citation")))
		}
	case "input_json_delta":
		if kind == "tool_use" || kind == "server_tool_use" {
			buffer := s.buffers[block] + jsText(delta.Get("partial_json"))
			next := block.Clone()
			next.Delete("input")
			next.Set("input", pendingInput{})
			delete(s.buffers, block)
			s.buffers[next] = buffer
			content[i] = next
		}
	case "thinking_delta":
		if kind == "thinking" {
			content[i] = block.Clone().Set("thinking", jsText(block.Get("thinking"))+jsText(delta.Get("thinking")))
		}
	case "signature_delta":
		if kind == "thinking" {
			content[i] = block.Clone().Set("signature", delta.Get("signature"))
		}
	}
	return nil
}

func (s *messageStream) messageDelta(event *js.Object) error {
	delta, ok := event.Get("delta").(*js.Object)
	usage := event.Get("usage")
	own, hasUsage := s.snapshot.Get("usage").(*js.Object)
	if (!ok && js.IsNullish(event.Get("delta"))) || js.IsNullish(usage) || !hasUsage {
		return &sdkError{class: errSDK, cause: errTypeError}
	}
	field := func(key string) any {
		if delta == nil {
			return js.Undef
		}
		return delta.Get(key)
	}
	s.snapshot.Set("stop_reason", field("stop_reason"))
	s.snapshot.Set("stop_sequence", field("stop_sequence"))
	s.snapshot.Set("stop_details", field("stop_details"))
	own.Set("output_tokens", get(usage, "output_tokens"))
	if container := field("container"); !js.IsNullish(container) {
		s.snapshot.Set("container", container)
	}
	for _, key := range []string{"input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "server_tool_use", "output_tokens_details"} {
		if v := get(usage, key); !js.IsNullish(v) {
			own.Set(key, v)
		}
	}
	return nil
}

// add is #addStreamEvent with #accumulateMessage.
func (s *messageStream) add(value any) error {
	if value == nil {
		return &sdkError{class: errSDK, cause: errTypeError}
	}
	event, ok := value.(*js.Object)
	if !ok {
		return nil
	}
	kind := str(event.Get("type"))
	if kind == "message_start" {
		if s.snapshot != nil {
			return sdkFailure(`Unexpected event order, got message_start before receiving "message_stop"`)
		}
		s.snapshot, _ = event.Get("message").(*js.Object)
		return nil
	}
	if s.snapshot == nil {
		return nil
	}
	switch kind {
	case "message_delta":
		if err := s.messageDelta(event); err != nil {
			return err
		}
		s.billed = event.Get("usage")
	case "content_block_start":
		content, ok := s.content()
		if !ok {
			return &sdkError{class: errSDK, cause: errTypeError}
		}
		s.snapshot.Set("content", append(content, spread(event.Get("content_block"))))
	case "content_block_delta":
		if err := s.delta(event); err != nil {
			return err
		}
		content, _ := s.content()
		if len(content) == 0 {
			return &sdkError{class: errSDK, cause: errTypeError}
		}
		delta := event.Get("delta")
		if str(get(delta, "type")) == "text_delta" && str(get(content[len(content)-1], "type")) == "text" {
			if s.handlers.OnText != nil {
				s.handlers.OnText(jsText(get(delta, "text")))
			}
		}
	case "content_block_stop":
		content, ok := s.content()
		if !ok {
			return &sdkError{class: errSDK, cause: errTypeError}
		}
		if i, ok := index(event.Get("index"), len(content)); ok {
			if err := s.materialize(content[i]); err != nil {
				return err
			}
		}
		if s.handlers.OnBlock != nil {
			var last any = js.Undef
			if len(content) > 0 {
				last = content[len(content)-1]
				if err := s.materialize(last); err != nil {
					return err
				}
			}
			s.handlers.OnBlock(last)
		}
	case "message_stop":
		content, ok := s.content()
		if !ok {
			return &sdkError{class: errSDK, cause: errTypeError}
		}
		blocks := make([]any, len(content))
		for i, block := range content {
			blocks[i] = block
			if str(get(block, "type")) == "text" {
				blocks[i] = spread(block)
			}
		}
		s.final = s.snapshot.Clone().Set("content", blocks).Set("parsed_output", nil)
	}
	return nil
}

func (s *messageStream) chunk(sse *serverSentEvent, headers http.Header) error {
	if sse == nil || sse.event == nil || *sse.event == "ping" {
		return nil
	}
	if *sse.event == "error" {
		body := errorBody(sse.data)
		if _, err := js.Parse([]byte(sse.data)); err != nil {
			body = sse.data
		}
		return &sdkError{class: errStatus, body: body, header: headers}
	}
	if sse.data == "" {
		return nil
	}
	event, err := js.Parse([]byte(sse.data))
	if err != nil {
		return &sdkError{class: errSDK, cause: err}
	}
	return s.add(event)
}

// read takes the events of a body until it ends or one of them fails.
func (s *messageStream) read(signal context.Context, body io.Reader, headers http.Header) error {
	lines, events := newLineDecoder(), &sseDecoder{}
	handle := func(list []string) error {
		for _, line := range list {
			if err := s.chunk(events.decode(line), headers); err != nil {
				return err
			}
		}
		return nil
	}
	buffer := make([]byte, 32<<10)
	for {
		n, err := body.Read(buffer)
		if signal.Err() != nil {
			return &sdkError{class: errAbort}
		}
		if n > 0 {
			if failed := handle(lines.decode(buffer[:n])); failed != nil {
				return failed
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return &sdkError{class: errConnection, cause: err}
		}
	}
	if err := handle(lines.flush()); err != nil {
		return err
	}
	if signal.Err() != nil {
		return &sdkError{class: errAbort}
	}
	return nil
}

// stream is messages.stream(…).finalMessage(): the message, the usage of its
// last message_delta and the response headers.
func (c sdkClient) stream(signal context.Context, body *js.Object, handlers Handlers) (*js.Object, any, http.Header, error) {
	request := body.Clone().Set("stream", true)
	res, stop, err := c.send(signal, request, true, handlers.OnActivity)
	if err != nil {
		return nil, nil, nil, err
	}
	defer stop()
	s := &messageStream{handlers: handlers, buffers: map[*js.Object]string{}}
	if err := s.read(signal, res.Body, res.Header); err != nil {
		return nil, nil, nil, err
	}
	if s.snapshot == nil {
		return nil, nil, nil, sdkFailure("request ended without sending any chunks")
	}
	if s.final == nil {
		return nil, nil, nil, sdkFailure("stream ended without producing a Message with role=assistant")
	}
	blocks, _ := s.final.Get("content").([]any)
	for _, block := range blocks {
		if err := s.materialize(block); err != nil {
			return nil, nil, nil, err
		}
	}
	return s.final, s.billed, res.Header, nil
}
