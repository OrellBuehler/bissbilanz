// Package routes is the MCP server over HTTP: src/routes/api/mcp and the SDK's
// Streamable HTTP transport as that route uses it.
package routes

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp/protocol"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/mcp", web.Methods{GET: headless(withSession), POST: post, DELETE: withSession})
	r.Handle("/api/mcp/status", web.Methods{GET: status})
}

// headless sends a HEAD answer as Bun does for a Response made of a string:
// without a length.
func headless(handler web.Handler) web.Handler {
	return func(e *web.Event) (*web.Response, error) {
		response, err := handler(e)
		if response != nil && e.Method == http.MethodHead {
			response.Body, response.Stream = nil, func(context.Context, web.Flusher) error { return nil }
		}
		return response, err
	}
}

func refused(e *web.Event, reason string, response *web.Response) (*web.Response, error) {
	report.Annotate(e.Ctx(), "mcp.refusal", reason)
	return response, nil
}

// routeError is jsonRpcError of the route; the transport orders its keys differently.
func routeError(status, code int, message string) *web.Response {
	return web.JSONStatus(status, js.NewObject("jsonrpc", "2.0", "id", nil, "error", js.NewObject("code", code, "message", message)))
}

// authenticate is authenticateRequest; a response turns the request away.
func authenticate(e *web.Event) (string, *web.Response, error) {
	if token, ok := strings.CutPrefix(e.Header("Authorization"), "Bearer "); ok {
		found, err := auth.ValidateAccessToken(e.Ctx(), token)
		if err != nil {
			return "", nil, err
		}
		if found != nil {
			for _, scope := range found.Scopes {
				if scope == auth.ScopeAPI {
					return found.UserID, nil, nil
				}
			}
		}
	}
	const message = "Missing or invalid bearer token."
	base := app.Config().App.URL
	if base == "" {
		base = e.URL.Origin()
	}
	response := web.JSONStatus(401, js.NewObject("error", "unauthorized", "message", message)).Set("WWW-Authenticate",
		`Bearer realm="bissbilanz", resource_metadata="`+strings.TrimSuffix(base, "/")+
			`/.well-known/oauth-protected-resource/api/mcp", scope="mcp:access", error="invalid_token", error_description="`+message+`"`)
	response, err := refused(e, "not_signed_in", response)
	return "", response, err
}

func post(e *web.Event) (*web.Response, error) {
	userID, response, err := authenticate(e)
	if response != nil || err != nil {
		return response, err
	}
	if err := api.RateLimit("mcp:"+userID, 300, api.Minute); err != nil {
		seconds := api.RetryAfter(err)
		report.Breadcrumb(e.Ctx(), "rate-limit", err.Error(), true, map[string]any{"retryAfterSeconds": seconds})
		return refused(e, "rate_limited",
			routeError(429, -32000, "Rate limit exceeded").Set("Retry-After", strconv.Itoa(seconds)))
	}

	if id := e.Header("Mcp-Session-Id"); id != "" {
		s := sessions.use(id, userID)
		if s == nil {
			return refused(e, "connection_not_found", routeError(404, -32001, "Session not found"))
		}
		return handleWith(e, s)
	}

	body, err := e.JSON()
	if err != nil {
		if e.TooLarge() {
			return nil, err
		}
		report.Error(e.Ctx(), err, report.Warning)
		return refused(e, "parse_error", routeError(400, -32700, "Parse error: Invalid JSON"))
	}
	if !containsInitialize(body) {
		report.Annotate(e.Ctx(), "mcp.method", requestMethods(body))
		return refused(e, "initialization_required", routeError(400, -32600, "Invalid Request: Initialization required"))
	}
	sessions.enforceUserCap(userID)
	if sessions.size() >= maxSessions {
		return refused(e, "too_many_connections", routeError(503, -32000, "Too many active sessions"))
	}
	return handleWith(e, newSession(userID))
}

func containsInitialize(body any) bool {
	if list, ok := body.([]any); ok {
		for _, message := range list {
			if protocol.IsInitialize(message) {
				return true
			}
		}
		return false
	}
	return protocol.IsInitialize(body)
}

// requestMethods names the methods of a body for the span of a refused request.
func requestMethods(body any) string {
	messages, ok := body.([]any)
	if !ok {
		messages = []any{body}
	}
	var methods []string
	seen := map[string]bool{}
	for _, message := range messages {
		method := "none"
		if o, ok := message.(*js.Object); ok {
			if name, ok := o.Get("method").(string); ok {
				method = name
			}
		}
		if !seen[method] {
			seen[method] = true
			methods = append(methods, method)
		}
	}
	return js.Slice(strings.Join(methods, ","), 0, 120)
}

// withSession answers GET and DELETE, which need a session.
func withSession(e *web.Event) (*web.Response, error) {
	userID, response, err := authenticate(e)
	if response != nil || err != nil {
		return response, err
	}
	id := e.Header("Mcp-Session-Id")
	if id == "" {
		return refused(e, "missing_connection_id", routeError(400, -32000, "Missing mcp-session-id header"))
	}
	s := sessions.use(id, userID)
	if s == nil {
		return refused(e, "connection_not_found", routeError(404, -32001, "Session not found"))
	}
	return handleWith(e, s)
}

func handleWith(e *web.Event, s *session) (*web.Response, error) {
	var response *web.Response
	var message string
	var err error
	switch e.Method {
	case http.MethodPost:
		response, message, err = s.handlePost(e)
	case http.MethodGet:
		response, message = s.handleGet(e)
	case http.MethodDelete:
		response, message = s.handleDelete(e)
	default:
		response, message = methodNotAllowed()
	}
	if err != nil {
		return nil, err
	}
	if response.Status < 400 {
		return response, nil
	}
	report.Annotate(e.Ctx(), "mcp.refusal.message", js.Slice(message, 0, 120))
	return refused(e, "transport", response)
}

// StartSweep drops the sessions nobody used for an hour, every ten minutes.
func StartSweep(ctx context.Context) {
	report.Go("mcp-session-sweep", func() {
		ticker := time.NewTicker(10 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				sessions.sweep(sessionTTL)
			}
		}
	})
}
