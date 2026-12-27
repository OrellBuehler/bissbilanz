// Package admin is what only admins do: users and their access to Claude, the
// model catalogue and the server-wide Claude settings.
package admin

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// IsSession is isAdminSession: an admin signed in to the web, never a token.
func IsSession(l web.Locals) bool {
	return l.User != nil && l.User.IsAdmin && l.Session != nil && l.TokenScopes == nil
}

// Require is requireAdmin: to everyone else the route does not exist.
func Require(e *web.Event) (string, error) {
	if !IsSession(e.Locals) {
		return "", api.Fail(404, "Not found")
	}
	return e.Locals.User.ID, nil
}

// RequireActor is requireAdminActor.
func RequireActor(e *web.Event) (audit.Actor, error) {
	userID, err := Require(e)
	if err != nil {
		return audit.Actor{}, err
	}
	label := userID
	if email := e.Locals.User.Email; email != nil {
		label = *email
	}
	return audit.Actor{UserID: &userID, Label: label}, nil
}
