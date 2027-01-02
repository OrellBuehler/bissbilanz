// Package hooks is hooks.server.ts: what happens to a request before and after
// its handler.
package hooks

import (
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

var (
	sessionCookie      = regexp.MustCompile(`(?:^|;\s*)session=`)
	widgetInstallation = regexp.MustCompile(`^/api/widgets/installations/[^/]+$`)
)

func hasPrefix(path string, prefixes ...string) bool {
	return slices.ContainsFunc(prefixes, func(p string) bool { return strings.HasPrefix(path, p) })
}

func isMCPRoute(path string) bool {
	return hasPrefix(path, "/api/mcp", "/api/oauth/", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource")
}

// isCrossOrigin: paths that need CORS and are exempt from the origin check.
func isCrossOrigin(path string) bool {
	return hasPrefix(path, "/api/mcp", "/api/oauth/", "/.well-known/") || path == "/token"
}

// isFormPostCallback: Sign in with Apple answers with a cross-site form POST,
// which its single-use state protects.
func isFormPostCallback(path string) bool {
	return path == "/api/auth/callback/apple" || path == "/api/auth/mobile/callback/apple"
}

// isSignIn: the sign-in page's own requests come without a session cookie, so
// they are checked regardless.
func isSignIn(path string) bool {
	return hasPrefix(path, "/api/auth/local/", "/api/auth/passkey/") || path == "/api/auth/second-factor"
}

func isWrite(method string) bool {
	return method == "POST" || method == "PUT" || method == "PATCH" || method == "DELETE"
}

func isCSRFViolation(e *web.Event) bool {
	path := e.URL.Pathname
	if isCrossOrigin(path) || isFormPostCallback(path) || !isWrite(e.Method) {
		return false
	}
	if !isSignIn(path) {
		if strings.HasPrefix(e.Header("Authorization"), "Bearer ") || !sessionCookie.MatchString(e.Header("Cookie")) {
			return false
		}
	}
	if site := e.Header("Sec-Fetch-Site"); site != "" {
		return site != "same-origin" && site != "none"
	}
	return e.Header("Origin") != e.URL.Origin()
}

// widgetTokenAllows is what the widget extension's narrow token may do.
func widgetTokenAllows(method, path string) bool {
	return (method == "GET" && path == "/api/widgets/summary") ||
		(method == "DELETE" && widgetInstallation.MatchString(path))
}

func setCORS(h http.Header) {
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
	h.Set("Access-Control-Allow-Headers", "*")
	h.Set("Access-Control-Expose-Headers", "Mcp-Session-Id, WWW-Authenticate")
}

func setSecurity(h http.Header) {
	h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
	h.Set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
}

func retried[T any](e *web.Event, fn func() (T, error)) (out T, err error) {
	err = db.Retry(e.Ctx(), func() (err error) { out, err = fn(); return err })
	return out, err
}

// bearer signs the event in with its token. A response ends the request.
func bearer(e *web.Event, token string) (*web.Response, error) {
	ctx, cfg := e.Ctx(), app.Config()
	if cfg.TestMode && cfg.TestAuthToken != "" && token == cfg.TestAuthToken {
		user, err := retried(e, func() (*db.UsersRow, error) { return auth.UserByID(ctx, cfg.TestUserID) })
		if err != nil {
			return nil, err
		}
		e.Locals.TokenScopes = []string{auth.ScopeAPI, auth.ScopeAccount}
		if user != nil {
			e.Locals.User = user
			return nil, nil
		}
	}
	found, err := retried(e, func() (*auth.AccessToken, error) { return auth.ValidateAccessToken(ctx, token) })
	if err != nil || found == nil {
		return nil, err
	}
	widget := slices.Contains(found.Scopes, auth.ScopeWidgets) && widgetTokenAllows(e.Method, e.URL.Pathname)
	if !slices.Contains(found.Scopes, auth.ScopeAPI) && !widget {
		return web.JSONStatus(403, api.ErrorBody("insufficient_scope")), nil
	}
	user, err := retried(e, func() (*db.UsersRow, error) { return auth.UserByID(ctx, found.UserID) })
	if err != nil {
		return nil, err
	}
	if user == nil {
		return api.Unauthorized(), nil
	}
	e.Locals.User, e.Locals.TokenScopes, e.Locals.TokenFamilyID = user, found.Scopes, found.FamilyID
	return nil, nil
}

func identity(e *web.Event, sentCookie bool) string {
	switch {
	case e.Locals.Session != nil:
		return "browser"
	case e.Locals.User != nil:
		return "api"
	case strings.HasPrefix(e.Header("Authorization"), "Bearer "):
		return "api_rejected"
	case sentCookie:
		return "browser_rejected"
	}
	return "signed_out"
}

func session(e *web.Event, resolve web.Resolve) (*web.Response, error) {
	path := e.URL.Pathname
	if !app.Config().MCP.Enabled && isMCPRoute(path) {
		return web.Text(404, "Not Found"), nil
	}
	cross := isCrossOrigin(path)
	if e.Method == "OPTIONS" && cross {
		r := web.NoContent()
		setCORS(r.Header)
		return r, nil
	}
	if isCSRFViolation(e) {
		return web.Text(403, "Cross-site requests are forbidden"), nil
	}

	cookie, _ := e.Cookies.Get("session")
	if cookie != "" {
		err := db.Retry(e.Ctx(), func() (err error) {
			e.Locals.Session, e.Locals.User, err = auth.SessionWithUser(e.Ctx(), cookie)
			return err
		})
		if err != nil {
			return nil, err
		}
	}
	if e.Locals.User == nil && hasPrefix(path, "/api/", "/uploads/") {
		if token, ok := strings.CutPrefix(e.Header("Authorization"), "Bearer "); ok {
			if r, err := bearer(e, token); r != nil || err != nil {
				return r, err
			}
		}
	}
	api_ := strings.HasPrefix(path, "/api/")
	if api_ {
		report.Annotate(e.Ctx(), "client.identity", identity(e, cookie != ""))
	}
	plain := withoutLanguage(path)
	if err := pageRedirect(e, plain); err != nil {
		return nil, err
	}
	// An address without a page is a real 404, not a way to the sign-in page.
	if !isPublic(plain) && e.Locals.User == nil && e.RouteID != "" {
		return nil, web.Redirect(302, signin.PathFor("/login", e.Locale))
	}
	if e.Locals.User != nil && api_ && !isMCPRoute(path) && isWrite(e.Method) {
		if err := api.RateLimitWrite(e.Locals.User.ID, path); err != nil {
			return api.RateLimitedResponse(e.Ctx(), err, js.NewObject("error", "Rate limit exceeded")), nil
		}
	}

	response := resolve(e)
	if cross {
		setCORS(response.Header)
	} else {
		setSecurity(response.Header)
	}
	return response, nil
}
