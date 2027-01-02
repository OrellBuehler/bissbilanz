package claude

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
)

// The part of @anthropic-ai/sdk that the server uses: POST /v1/messages without
// retries, its errors, and the message a stream adds up to.

const (
	anthropicBaseURL = "https://api.anthropic.com"
	anthropicVersion = "2026-10-21"
)

// The classes of the SDK's errors.
const (
	// errStatus is APIError: an answer above 299, or an error event of a stream,
	// which has no status.
	errStatus = iota
	errConnection
	errTimeout
	errAbort
	// errSDK is a bare AnthropicError.
	errSDK
)

type sdkError struct {
	class  int
	status int
	// body is the parsed error body, nil when it is no JSON or a falsy value.
	body   any
	header http.Header
	cause  error
}

func (e *sdkError) Error() string {
	switch e.class {
	case errStatus:
		if e.body != nil {
			return "Anthropic API error: " + string(js.Stringify(e.body))
		}
		return "Anthropic API error"
	case errTimeout:
		return "Request timed out."
	case errAbort:
		return "Request was aborted."
	case errSDK:
		return e.cause.Error()
	}
	return "Connection error."
}

func (e *sdkError) Unwrap() error { return e.cause }

func (e *sdkError) requestID() string {
	if e.header == nil {
		return ""
	}
	id, _ := header(e.header, "request-id")
	return id
}

func sdkFailure(message string) error { return &sdkError{class: errSDK, cause: errors.New(message)} }

// errTypeError stands for the TypeErrors the original would throw on an answer
// that has not the shape of a message.
var errTypeError = errors.New("TypeError: undefined is not an object")

var errRequestTimeout = errors.New("request timed out")

type sdkClient struct {
	baseURL, apiKey string
	timeout         time.Duration
	// custom are the headers of ANTHROPIC_CUSTOM_HEADERS.
	custom [][2]string
}

func newSDKClient(baseURL, apiKey, customHeaders string) sdkClient {
	if baseURL == "" {
		baseURL = anthropicBaseURL
	}
	c := sdkClient{baseURL: baseURL, apiKey: apiKey, timeout: config.RequestTimeout}
	for line := range strings.SplitSeq(customHeaders, "\n") {
		if name, value, ok := strings.Cut(line, ":"); ok {
			c.custom = append(c.custom, [2]string{js.Trim(name), js.Trim(value)})
		}
	}
	return c
}

// send posts a request and returns a successful answer with its body still to be
// read; stop releases it. The timeout covers the wait for the headers and the body,
// but only the headers of a stream that is answered.
func (c sdkClient) send(signal context.Context, body *js.Object, stream bool, activity func()) (res *http.Response, stop func(), err error) {
	if signal.Err() != nil {
		return nil, nil, &sdkError{class: errAbort}
	}
	ctx, cancel := context.WithCancelCause(signal)
	timer := time.AfterFunc(c.timeout, func() { cancel(errRequestTimeout) })
	path := c.baseURL
	if strings.HasSuffix(path, "/") {
		path += "v1/messages"
	} else {
		path += "/v1/messages"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, path, bytes.NewReader(js.Stringify(body)))
	if err != nil {
		timer.Stop()
		cancel(nil)
		return nil, nil, &sdkError{class: errConnection, cause: err}
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Anthropic-Version", anthropicVersion)
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	for _, h := range c.custom {
		req.Header.Set(h[0], h[1])
	}
	req.Header.Set("Content-Type", "application/json")
	if stream {
		req.Header.Set("X-Stainless-Helper-Method", "stream")
	}
	res, err = outbound.Client.Do(req)
	if err != nil {
		timer.Stop()
		timedOut := context.Cause(ctx) == errRequestTimeout
		cancel(nil)
		var network net.Error
		switch {
		case signal.Err() != nil:
			return nil, nil, &sdkError{class: errAbort}
		case timedOut || (errors.As(err, &network) && network.Timeout()):
			return nil, nil, &sdkError{class: errTimeout, cause: err}
		}
		return nil, nil, &sdkError{class: errConnection, cause: err}
	}
	if activity != nil {
		activity()
		res.Body = &watched{res.Body, activity}
	}
	responseBody := res.Body
	stop = func() {
		timer.Stop()
		responseBody.Close()
		cancel(nil)
	}
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		if stream {
			timer.Stop()
		}
		return res, stop, nil
	}
	defer stop()
	failure := &sdkError{class: errStatus, status: res.StatusCode, header: res.Header}
	if raw, err := io.ReadAll(res.Body); err == nil {
		failure.body = errorBody(js.DecodeText(raw))
	}
	return nil, nil, failure
}

// bodyError is what reading a body that is no stream fails with: a cut connection
// and the timeout are errors of the SDK, an abort is none.
func bodyError(signal context.Context, res *http.Response, err error) error {
	switch {
	case signal.Err() != nil:
		return err
	case context.Cause(res.Request.Context()) == errRequestTimeout:
		return &sdkError{class: errTimeout, cause: err}
	}
	return &sdkError{class: errConnection, cause: err}
}

type watched struct {
	io.ReadCloser
	activity func()
}

func (w *watched) Read(p []byte) (int, error) {
	n, err := w.ReadCloser.Read(p)
	if n > 0 {
		w.activity()
	}
	return n, err
}

// errorBody is safeJSON where its result is truthy.
func errorBody(text string) any {
	v, err := js.Parse([]byte(text))
	if err != nil || v == false || v == 0.0 || v == "" {
		return nil
	}
	return v
}

func isJSONType(contentType string) bool {
	media, _, _ := strings.Cut(contentType, ";")
	media = js.Trim(media)
	return strings.Contains(media, "application/json") || strings.HasSuffix(media, "+json")
}

// create is messages.create without streaming: the parsed body (a string for one
// that is not JSON) and the response headers.
func (c sdkClient) create(signal context.Context, body *js.Object) (any, http.Header, error) {
	res, stop, err := c.send(signal, body, false, nil)
	if err != nil {
		return nil, nil, err
	}
	defer stop()
	if res.StatusCode == http.StatusNoContent {
		return nil, res.Header, nil
	}
	contentType := res.Header.Get("Content-Type")
	if isJSONType(contentType) && res.Header.Get("Content-Length") == "0" {
		return js.Undef, res.Header, nil
	}
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, nil, bodyError(signal, res, err)
	}
	if !isJSONType(contentType) {
		return js.DecodeText(raw), res.Header, nil
	}
	parsed, err := js.Parse([]byte(js.DecodeText(raw)))
	if err != nil {
		return nil, nil, err
	}
	return parsed, res.Header, nil
}
