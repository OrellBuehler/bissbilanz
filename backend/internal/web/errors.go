package web

import (
	_ "embed"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// HTTPError is SvelteKit's error(status, message).
type HTTPError struct {
	Status  int
	Message string
}

func (e *HTTPError) Error() string { return e.Message }

func Error(status int, message string) error { return &HTTPError{status, message} }

// RedirectError is SvelteKit's redirect(status, location).
type RedirectError struct {
	Status   int
	Location string
}

func (e *RedirectError) Error() string { return "redirect to " + e.Location }

func Redirect(status int, location string) error { return &RedirectError{status, location} }

//go:embed error.html
var errorPage string

var acceptPart = regexp.MustCompile(`^[ \t]*([^/ \t]+)/([^; \t]+)[ \t]*(?:;[ \t]*q=([0-9.]+))?`)

// Negotiate picks the type of the list that an Accept header prefers.
func Negotiate(accept string, types ...string) string {
	type part struct {
		kind, sub string
		q         float64
	}
	var parts []part
	for piece := range strings.SplitSeq(accept, ",") {
		if m := acceptPart.FindStringSubmatch(piece); m != nil {
			q := 1.0
			if m[3] != "" {
				q, _ = strconv.ParseFloat(m[3], 64)
			}
			parts = append(parts, part{m[1], m[2], q})
		}
	}
	slices.SortStableFunc(parts, func(a, b part) int {
		star := func(a, b bool) int {
			switch {
			case a == b:
				return 0
			case a:
				return 1
			}
			return -1
		}
		switch {
		case a.q > b.q:
			return -1
		case a.q < b.q:
			return 1
		}
		if c := star(a.sub == "*", b.sub == "*"); c != 0 {
			return c
		}
		return star(a.kind == "*", b.kind == "*")
	})
	accepted, best := "", len(parts)
	for _, t := range types {
		kind, sub, _ := strings.Cut(t, "/")
		at := slices.IndexFunc(parts, func(p part) bool {
			return (p.kind == kind || p.kind == "*") && (p.sub == sub || p.sub == "*")
		})
		if at >= 0 && at < best {
			accepted, best = t, at
		}
	}
	return accepted
}

// errorResponse is handle_fatal_error: what SvelteKit answers when an endpoint throws.
func (e *Event) errorResponse(err error) *Response {
	var redirect *RedirectError
	if errors.As(err, &redirect) {
		return Redirection(redirect.Status, redirect.Location)
	}
	body := struct {
		Status  int    `json:"status"`
		Message string `json:"message"`
	}{http.StatusInternalServerError, "Internal Error"}
	var app *HTTPError
	if errors.As(err, &app) {
		body.Status, body.Message = app.Status, app.Message
	} else if e.server.OnError != nil {
		e.server.OnError(e, err)
	}
	accept := e.Header("Accept")
	if accept == "" {
		accept = "text/html"
	}
	if Negotiate(accept, "application/json", "text/html") == "application/json" {
		return KitJSON(body.Status, body)
	}
	message := strings.NewReplacer("&", "&amp;", "<", "&lt;").Replace(body.Message)
	page := strings.NewReplacer("%sveltekit.status%", strconv.Itoa(body.Status), "%sveltekit.error.message%", message).Replace(errorPage)
	return KitText(body.Status, page).Set("Content-Type", "text/html; charset=utf-8")
}
