package outbound

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

var upstreamH2 *url.URL

// RedirectHTTP2 sends every later HTTP2 request to the harness's fake upstream,
// which speaks HTTP/2 without TLS.
func RedirectHTTP2(target string) error {
	u, err := url.Parse(target)
	if err == nil {
		upstreamH2 = u
	}
	return err
}

// HTTP2 sends POSTs as the original does through node:http2: only the given
// headers, one connection per origin, closed after idling. A connection a
// request timed out on is never used again, and its other requests fail.
type HTTP2 struct {
	Timeout, Idle time.Duration

	mu    sync.Mutex
	conns map[string]*h2Conn
}

type h2Conn struct {
	transport *http.Transport
	ctx       context.Context
	discard   context.CancelFunc
}

func (c *HTTP2) conn(origin string) *h2Conn {
	c.mu.Lock()
	defer c.mu.Unlock()
	if conn := c.conns[origin]; conn != nil {
		return conn
	}
	protocols := &http.Protocols{}
	if upstreamH2 == nil {
		protocols.SetHTTP2(true)
	} else {
		protocols.SetUnencryptedHTTP2(true)
	}
	ctx, cancel := context.WithCancel(context.Background())
	conn := &h2Conn{&http.Transport{Protocols: protocols, DisableCompression: true, IdleConnTimeout: c.Idle}, ctx, cancel}
	if c.conns == nil {
		c.conns = map[string]*h2Conn{}
	}
	c.conns[origin] = conn
	return conn
}

func (c *HTTP2) drop(origin string, conn *h2Conn) {
	c.mu.Lock()
	if c.conns[origin] == conn {
		delete(c.conns, origin)
	}
	c.mu.Unlock()
	conn.discard()
	conn.transport.CloseIdleConnections()
}

var errTimedOut = errors.New("request timed out")

// Post returns the status and body of the answer.
func (c *HTTP2) Post(origin, path string, headers map[string]string, body string) (int, []byte, error) {
	conn := c.conn(origin)
	ctx, cancel := context.WithTimeoutCause(conn.ctx, c.Timeout, errTimedOut)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, origin+path, io.NopCloser(strings.NewReader(body)))
	if err != nil {
		return 0, nil, err
	}
	// An empty value keeps net/http from naming itself.
	r.Header.Set("User-Agent", "")
	for name, value := range headers {
		r.Header.Set(name, value)
	}
	if upstreamH2 != nil {
		r.Header.Set("X-Parity-Host", r.URL.Host)
		r.URL.Scheme, r.URL.Host, r.Host = upstreamH2.Scheme, upstreamH2.Host, ""
	}
	fail := func(err error) (int, []byte, error) {
		if errors.Is(context.Cause(ctx), errTimedOut) {
			c.drop(origin, conn)
			err = errTimedOut
		}
		return 0, nil, err
	}
	response, err := conn.transport.RoundTrip(r)
	if err != nil {
		return fail(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		return fail(err)
	}
	return response.StatusCode, data, nil
}
