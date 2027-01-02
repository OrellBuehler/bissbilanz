package hooks

import (
	"cmp"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// withoutLanguage is the path of a German page in its English form.
func withoutLanguage(path string) string {
	if rest, ok := strings.CutPrefix(path, "/de"); ok && (rest == "" || rest[0] == '/') {
		return cmp.Or(rest, "/")
	}
	return path
}

// isPublic: the pages and endpoints that need no session of their own.
func isPublic(path string) bool {
	return path == "/" || hasPrefix(path, "/login", "/privacy", "/account-deletion", "/support", "/help", "/embed/", "/app-shell",
		"/sitemap.xml", "/api/", "/authorize", "/token", "/oauth/", "/.well-known/", "/uploads/", "/_app/")
}

var movedPage = regexp.MustCompile(`^/app(?:/+(.*))?$`)

// pageRedirect is where an address leads that is not shown itself: what only the
// server can decide about a page, before one is sent.
func pageRedirect(e *web.Event, path string) error {
	if e.Method != "GET" && e.Method != "HEAD" {
		return nil
	}
	if path == "/" && e.Locals.User != nil {
		return web.Redirect(302, signin.PathFor("/home", e.Locale))
	}
	// The app's pages were below /app; old bookmarks and installed web apps still go there.
	if moved := movedPage.FindStringSubmatch(path); moved != nil {
		return web.Redirect(301, "/"+moved[1])
	}
	// The iOS app comes here from native Sign in with Apple, with the ticket in the link.
	if path == "/login/verify" {
		if ticket := e.Query().Value("ticket"); ticket != "" {
			signin.SetSecondFactorCookie(e.Cookies, ticket)
			return web.Redirect(302, signin.PathFor("/login/verify", e.Locale))
		}
	}
	return nil
}
