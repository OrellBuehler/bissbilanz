package web

import (
	"bytes"
	"io"
)

// Fetch is event.fetch for a route of this server: the request runs through the
// hooks again, with the headers of this one.
func (e *Event) Fetch(method, path string, body []byte) *Response {
	r := e.Request.Clone(e.Request.Context())
	r.Method, r.Body, r.ContentLength = method, io.NopCloser(bytes.NewReader(body)), int64(len(body))
	if r.Header.Get("Accept") == "" {
		r.Header.Set("Accept", "*/*")
	}
	if r.Header.Get("Origin") == "" && method != "GET" && method != "HEAD" {
		r.Header.Set("Origin", e.URL.Origin())
	}
	u := *e.URL
	u.Pathname, u.Search = path, ""
	found, params := e.server.Router.find(path)
	if found == nil {
		return Text(404, "Not Found")
	}
	sub := &Event{
		Request: r, Method: method, URL: &u, Params: params, RouteID: found.id, Locale: "en",
		server: e.server, route: found, headers: map[string][]string{},
	}
	sub.Cookies = &Cookies{header: sub.Header("Cookie"), url: &u}
	return e.server.respond(sub)
}
