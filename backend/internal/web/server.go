package web

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// Resolve runs the rest of the chain. It answers every error itself, as
// SvelteKit's resolve does, so a hook always gets a response.
type Resolve func(e *Event) *Response

// Hook is a handle function. An error it returns skips the hooks outside it.
type Hook func(e *Event, resolve Resolve) (*Response, error)

// Server answers the routes of its router and passes every other request on.
type Server struct {
	Router *Router
	Hook   Hook
	// OnError hears about errors that are neither Error nor Redirect.
	OnError func(e *Event, err error)
	// Pages serves what no route matches; nil answers 501.
	Pages http.Handler

	Origin                                                string
	AddressHeader, ProtocolHeader, HostHeader, PortHeader string
	XFFDepth                                              int
	// BodyLimit is the largest body accepted, in bytes; 0 is no limit.
	BodyLimit int64
	// Idle is how long a connection may stand still while a body is read or an
	// answer is written; 0 is for ever.
	Idle time.Duration
}

var (
	errTooLarge = errors.New("web: request body too large")
	bytesForm   = regexp.MustCompile(`(?i)^(?:\d+(?:\.\d*)?|\.\d+)[KMG]?$`)
	wholeNumber = regexp.MustCompile(`^\d+$`)
)

// ConfigureFromEnv reads the variables @sveltejs/adapter-bun knows.
func (s *Server) ConfigureFromEnv(lookup func(string) (string, bool)) error {
	lower := func(name string) string {
		v, _ := lookup(name)
		return strings.ToLower(v)
	}
	s.AddressHeader, s.ProtocolHeader = lower("ADDRESS_HEADER"), lower("PROTOCOL_HEADER")
	s.HostHeader, s.PortHeader = lower("HOST_HEADER"), lower("PORT_HEADER")
	s.XFFDepth = 1
	if v, ok := lookup("XFF_DEPTH"); ok {
		n, err := strconv.Atoi(v)
		if err != nil || !wholeNumber.MatchString(v) || n < 1 {
			return fmt.Errorf("invalid value for environment variable XFF_DEPTH: %q (expected an integer at least 1)", v)
		}
		s.XFFDepth = n
	}
	if v, ok := lookup("ORIGIN"); ok {
		u, parsed := weburl.Parse(js.Trim(v))
		if !parsed || (u.Scheme != "http" && u.Scheme != "https") {
			return fmt.Errorf("invalid value for environment variable ORIGIN: %q (expected an http:// or https:// URL, e.g. 'https://my.site')", v)
		}
		s.Origin = u.Origin()
	}
	s.BodyLimit = 512 * 1024
	if v, ok := lookup("BODY_SIZE_LIMIT"); ok && v != "Infinity" {
		if !bytesForm.MatchString(v) {
			return fmt.Errorf("invalid value for environment variable BODY_SIZE_LIMIT: %q (expected a non-negative number with an optional K, M, or G suffix, or Infinity)", v)
		}
		number, factor := v, 1.0
		switch v[len(v)-1] | 0x20 {
		case 'k':
			number, factor = v[:len(v)-1], 1<<10
		case 'm':
			number, factor = v[:len(v)-1], 1<<20
		case 'g':
			number, factor = v[:len(v)-1], 1<<30
		}
		n := js.ParseNumber(number) * factor
		if !js.IsSafeInteger(n) {
			return fmt.Errorf("invalid value for environment variable BODY_SIZE_LIMIT: %q (expected a non-negative number of whole bytes)", v)
		}
		s.BodyLimit = int64(n)
	} else if ok {
		s.BodyLimit = math.MaxInt64
	}
	return nil
}

// IdleTimeout reads CONNECTION_IDLE_TIMEOUT, Bun's default of 10 seconds without it.
func IdleTimeout(lookup func(string) (string, bool)) (time.Duration, error) {
	v, ok := lookup("CONNECTION_IDLE_TIMEOUT")
	if !ok {
		return 10 * time.Second, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || !wholeNumber.MatchString(v) || n > 255 {
		return 0, fmt.Errorf("invalid value for environment variable CONNECTION_IDLE_TIMEOUT: %q (expected an integer between 0 and 255)", v)
	}
	return time.Duration(n) * time.Second, nil
}

func (s *Server) requestURL(r *http.Request) (*weburl.URL, error) {
	origin := s.Origin
	if origin == "" {
		get := func(header string) string {
			if header == "" {
				return ""
			}
			if header == "host" {
				return r.Host
			}
			return r.Header.Get(header)
		}
		protocol := "https"
		if v := get(s.ProtocolHeader); v != "" {
			decoded, ok := weburl.DecodeURIComponent(v)
			if !ok || (!strings.EqualFold(decoded, "http") && !strings.EqualFold(decoded, "https")) {
				return nil, fmt.Errorf("the %s header names an invalid protocol", s.ProtocolHeader)
			}
			protocol = decoded
		}
		host := get(s.HostHeader)
		if host == "" {
			host = r.Host
		}
		if host == "" {
			return nil, errors.New("could not determine host from the host header")
		}
		if port := get(s.PortHeader); port != "" {
			if math.IsNaN(js.ParseNumber(port)) {
				return nil, fmt.Errorf("the %s header names an invalid port", s.PortHeader)
			}
			host += ":" + port
		}
		u, ok := weburl.Parse(protocol + "://" + host)
		if !ok {
			return nil, errors.New("invalid host header")
		}
		origin = u.Origin()
	}
	target := r.RequestURI
	if !strings.HasPrefix(target, "/") {
		absolute, ok := weburl.Parse(target)
		if !ok {
			return nil, errors.New("invalid request target")
		}
		target = absolute.Pathname + absolute.Search
	}
	u, ok := weburl.Parse(origin + target)
	if !ok {
		return nil, errors.New("invalid request URL")
	}
	u.Hash = ""
	return u, nil
}

func (s *Server) clientAddress(e *Event) (string, error) {
	if s.AddressHeader == "" {
		return e.socketAddress(), nil
	}
	value, ok := e.LookupHeader(s.AddressHeader)
	if !ok {
		return "", fmt.Errorf("address header was specified with ADDRESS_HEADER=%s but is absent from request", s.AddressHeader)
	}
	if s.AddressHeader != "x-forwarded-for" {
		return value, nil
	}
	addresses := strings.Split(value, ",")
	if s.XFFDepth > len(addresses) {
		return "", fmt.Errorf("XFF_DEPTH is %d, but only found %d addresses", s.XFFDepth, len(addresses))
	}
	return js.Trim(addresses[len(addresses)-s.XFFDepth]), nil
}

type limitedBody struct {
	io.ReadCloser
	left int64
	over bool
}

func (b *limitedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if b.left -= int64(n); b.left < 0 {
		b.over = true
		return 0, errTooLarge
	}
	return n, err
}

// delocalize is Paraglide's: a path under /de/ is the German form of the rest.
func delocalize(path string) (string, string) {
	if rest, ok := strings.CutPrefix(path, "/de/"); ok {
		return "/" + rest, "de"
	}
	if path == "/de" {
		return "/", "de"
	}
	return path, "en"
}

// Bun refuses a request whose line and headers are longer, or has more headers,
// before any application code.
const (
	maxHeadBytes = 16 * 1024
	maxHeaders   = 198
)

func headTooLarge(r *http.Request) bool {
	size := len(r.Method) + len(" ") + len(r.RequestURI) + len(" HTTP/1.1\r\n") + len("Host: \r\n") + len(r.Host) + len("\r\n")
	count := 1
	for name, values := range r.Header {
		for _, value := range values {
			size += len(name) + len(": ") + len(value) + len("\r\n")
			count++
		}
	}
	// net/http adds "Cache-Control: no-cache" to a request with that Pragma.
	if r.Header.Get("Pragma") == "no-cache" && r.Header.Get("Cache-Control") == "no-cache" {
		size -= len("Cache-Control: no-cache\r\n")
		count--
	}
	return size > maxHeadBytes || count > maxHeaders
}

func (s *Server) ServeHTTP(raw http.ResponseWriter, r *http.Request) {
	w := s.pace(raw, r)
	s.serve(w, r)
	if w.body != nil && !w.body.ended && w.Header().Get("Connection") != "close" {
		// Bun reads on after an answer that did not need the body, so the
		// connection serves the next request. An error closes it.
		if w.FlushError() == nil {
			_, _ = io.Copy(io.Discard, r.Body)
		}
	}
}

func (s *Server) serve(w *pacedWriter, r *http.Request) {
	if headTooLarge(r) {
		w.Header().Set("Connection", "close")
		w.Header()["Date"] = nil
		// "identity" keeps net/http from adding a length or chunking, as Bun sends neither.
		w.Header().Set("Transfer-Encoding", "identity")
		w.WriteHeader(http.StatusRequestHeaderFieldsTooLarge)
		return
	}
	if s.BodyLimit > 0 && r.ContentLength > s.BodyLimit {
		tooLarge(w)
		return
	}
	u, err := s.requestURL(r)
	if err != nil {
		log.Printf("Could not determine request origin: %v", err)
		s.write(w, r, Text(http.StatusBadRequest, "Bad Request"))
		return
	}
	path, locale := delocalize(u.Pathname)
	var found *route
	var params map[string]string
	if !strings.HasSuffix(path, "/__data.json") {
		found, params = s.Router.find(path)
	}
	if found == nil {
		if s.Pages == nil {
			s.write(w, r, Text(http.StatusNotImplemented, "not ported: "+path))
			return
		}
		s.Pages.ServeHTTP(w, r)
		return
	}
	for _, p := range u.Params() {
		if strings.HasPrefix(p.Key, "x-sveltekit-") {
			s.write(w, r, KitText(http.StatusBadRequest, `Cannot use reserved query parameter "`+p.Key+`"`))
			return
		}
	}
	if strings.HasSuffix(u.Pathname, "/") {
		trimmed := strings.TrimSuffix(u.Pathname, "/")
		last := trimmed[strings.LastIndexByte(strings.TrimSuffix(trimmed, "/"), '/')+1:]
		s.write(w, r, Redirection(http.StatusPermanentRedirect, "../"+last+u.Search).Set("x-sveltekit-normalize", "1"))
		return
	}

	body := &limitedBody{ReadCloser: r.Body, left: math.MaxInt64}
	if s.BodyLimit > 0 {
		body.left = s.BodyLimit
	}
	r.Body = body
	e := &Event{
		limit:   body,
		Request: r, Method: r.Method, URL: u, Params: params, RouteID: found.id, Locale: locale,
		server: s, route: found, headers: http.Header{},
	}
	header := e.Header("Cookie")
	e.Cookies = &Cookies{header: header, url: u}

	response := s.respond(e)
	if body.over {
		tooLarge(w)
		return
	}
	if w.body != nil && w.body.stalled {
		panic(http.ErrAbortHandler)
	}
	s.write(w, r, notModified(e, response))
}

func tooLarge(w *pacedWriter) {
	w.Header().Set("Connection", "close")
	w.Header()["Date"] = nil
	w.WriteHeader(http.StatusRequestEntityTooLarge)
}

func (s *Server) respond(e *Event) (response *Response) {
	defer func() {
		if v := recover(); v != nil {
			response = e.errorResponse(report.Panicked(v))
		}
	}()
	if s.Hook == nil {
		return s.resolve(e)
	}
	response, err := s.Hook(e, s.resolve)
	if err != nil {
		return e.errorResponse(err)
	}
	return response
}

func (s *Server) resolve(e *Event) *Response {
	response, err := s.endpoint(e)
	if err != nil {
		response = e.errorResponse(err)
	}
	for name, values := range e.headers {
		response.Header[name] = values
	}
	for _, line := range e.Cookies.lines() {
		response.Header.Add("Set-Cookie", line)
	}
	return response
}

func (s *Server) endpoint(e *Event) (response *Response, err error) {
	defer func() {
		if v := recover(); v != nil {
			response, err = nil, report.Panicked(v)
		}
	}()
	handler := e.route.methods.get(e.Method)
	if handler == nil {
		return KitText(http.StatusMethodNotAllowed, e.Method+" method not allowed").Set("Allow", e.route.methods.allowed()), nil
	}
	return handler(e)
}

func notModified(e *Event, r *Response) *Response {
	etag := r.Header.Get("Etag")
	if r.Status != http.StatusOK || etag == "" {
		return r
	}
	if want := e.Header("If-None-Match"); strings.TrimPrefix(want, "W/") != etag || (strings.HasPrefix(want, "W/") && !strings.HasPrefix(want, `W/"`)) {
		return r
	}
	out := Empty(http.StatusNotModified)
	for _, name := range []string{"Etag", "Cache-Control", "Content-Location", "Expires", "Vary", "Set-Cookie"} {
		if v := r.Header[name]; len(v) > 0 && v[0] != "" {
			out.Header[name] = v
		}
	}
	return out
}

func (s *Server) write(w *pacedWriter, r *http.Request, response *Response) {
	h := w.Header()
	for name, values := range response.Header {
		h[http.CanonicalHeaderKey(name)] = values
	}
	if _, ok := h["Content-Type"]; !ok {
		h["Content-Type"] = nil
	}
	if r.Method == http.MethodHead && h.Get("Content-Type") == bytesType {
		// Bun names the type of bytes only when it sends them.
		h["Content-Type"] = nil
	}
	if response.Stream != nil {
		if strings.HasPrefix(h.Get("Content-Type"), "text/event-stream") {
			h.Set("X-Accel-Buffering", "no")
		}
		w.WriteHeader(response.Status)
		if r.Method == http.MethodHead {
			return
		}
		if err := response.Stream(r.Context(), streamWriter{w}); err != nil && !errors.Is(err, context.Canceled) {
			log.Printf("stream failed: %v", err)
			panic(http.ErrAbortHandler)
		}
		return
	}
	if response.Status != http.StatusNoContent && response.Status != http.StatusNotModified {
		h.Set("Content-Length", strconv.Itoa(len(response.Body)))
	}
	w.WriteHeader(response.Status)
	if r.Method != http.MethodHead && len(response.Body) > 0 {
		// The client may be gone; there is nobody left to tell.
		_, _ = w.Write(response.Body)
	}
}

// Pages is the server that renders the pages.
type Pages struct {
	*httputil.ReverseProxy
	transport *http.Transport
}

// Release closes the connections no request is using.
func (p *Pages) Release() { p.transport.CloseIdleConnections() }

// NewPages passes requests on to the server that renders the pages, at an
// http:// address or a unix:// socket.
func NewPages(target string) (*Pages, error) {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy, transport.DisableCompression = nil, true
	transport.MaxIdleConnsPerHost = 32
	if socket, ok := strings.CutPrefix(target, "unix://"); ok {
		target = "http://pages"
		transport.DialContext = func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		}
	}
	u, err := url.Parse(target)
	if err != nil || u.Host == "" {
		return nil, fmt.Errorf("invalid page server address %q", target)
	}
	return &Pages{transport: transport, ReverseProxy: &httputil.ReverseProxy{
		FlushInterval: -1,
		Transport:     transport,
		Rewrite: func(p *httputil.ProxyRequest) {
			p.Out.URL.Scheme, p.Out.URL.Host = u.Scheme, u.Host
			p.Out.URL.RawQuery = p.In.URL.RawQuery
			p.Out.Host = p.In.Host
			if host, _, err := net.SplitHostPort(p.In.RemoteAddr); err == nil {
				p.Out.Header.Set("X-Forwarded-For", host)
			}
			for _, name := range []string{"X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "Forwarded"} {
				if v, ok := p.In.Header[name]; ok {
					p.Out.Header[name] = v
				}
			}
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			if !errors.Is(err, context.Canceled) {
				log.Printf("page server: %v", err)
				report.Error(r.Context(), fmt.Errorf("page server: %w", err), report.Warning, report.Job("page-server"))
			}
			w.WriteHeader(http.StatusBadGateway)
		},
	}}, nil
}
