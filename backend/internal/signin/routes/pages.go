package routes

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const factPrefix = "X-Bissbilanz-"

// PageFacts tells the page server what the sign-in pages read from this
// process's memory, and drops anything a client sends in the same headers.
func PageFacts(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name := range r.Header {
			if strings.HasPrefix(name, factPrefix) {
				delete(r.Header, name)
			}
		}
		path := r.URL.Path
		if rest, ok := strings.CutPrefix(path, "/de/"); ok {
			path = "/" + rest
		}
		path = strings.TrimRight(strings.TrimSuffix(path, "/__data.json"), "/")
		switch path {
		case "/login":
			if app, ok := weburl.ParseParams(r.URL.RawQuery).Get("app"); ok {
				r.Header.Set(factPrefix+"App-Sign-In", strconv.FormatBool(signin.IsAppSignInOpen(app)))
			}
		case "/login/verify":
			ticket := ""
			if cookie, err := r.Cookie(signin.SecondFactorCookie); err == nil {
				ticket = cookie.Value
			}
			r.Header.Set(factPrefix+"Second-Factor", strconv.FormatBool(signin.IsSecondFactorPending(ticket)))
		}
		next.ServeHTTP(w, r)
	})
}
