package routes

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// mcpClientRoute is a route of Settings › MCP: web sessions only, and only where
// the server has MCP on.
func mcpClientRoute(h func(*web.Event, *db.UsersRow) (*web.Response, error)) web.Handler {
	return securityRoute(func(e *web.Event, user *db.UsersRow, _ *db.SessionsRow) (*web.Response, error) {
		if !app.Config().MCP.Enabled {
			return nil, &signin.AuthError{Code: "not_available"}
		}
		return h(e, user)
	})
}

// mcpClient shows the account's own client. The first call creates it and is the
// only one that has its secret.
func mcpClient(e *web.Event, user *db.UsersRow) (*web.Response, error) {
	client, secret, err := auth.GetOrCreateOAuthClient(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	apps, err := auth.ListAuthorizedClients(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	var shown any
	if secret != "" {
		shown = secret
	}
	return web.JSON(js.NewObject(
		"clientId", client.ClientID,
		"clientSecret", shown,
		"serverUrl", auth.Issuer(e.URL)+"/api/mcp",
		"redirectUris", client.AllowedRedirectUris,
		"apps", apps,
	)), nil
}

func newClientSecret(e *web.Event, user *db.UsersRow) (*web.Response, error) {
	_, secret, err := auth.RegenerateClientSecret(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("clientSecret", secret)), nil
}

// isClientRedirect is what a user may add to their own client: https, or http on
// this computer.
func isClientRedirect(uri string) bool {
	u, ok := weburl.Parse(uri)
	return ok && (u.Scheme == "https" ||
		(u.Scheme == "http" && slices.Contains([]string{"localhost", "127.0.0.1", "[::1]"}, u.Hostname)))
}

func addRedirectURI(e *web.Event, user *db.UsersRow) (*web.Response, error) {
	body, err := readBody(e, "redirectUriSchema")
	if err != nil {
		return nil, err
	}
	uri := field(body, "redirectUri")
	if !isClientRedirect(uri) {
		return nil, &signin.AuthError{Code: "invalid_request"}
	}
	client, _, err := auth.GetOrCreateOAuthClient(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	updated, err := auth.AddAllowedRedirectURI(e.Ctx(), client.ClientID, uri)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("redirectUris", updated.AllowedRedirectUris)), nil
}

func removeRedirectURI(e *web.Event, user *db.UsersRow) (*web.Response, error) {
	uri := e.Query().Value("uri")
	if uri == "" {
		return nil, &signin.AuthError{Code: "invalid_request"}
	}
	client, _, err := auth.GetOrCreateOAuthClient(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	updated, err := auth.RemoveAllowedRedirectURI(e.Ctx(), client, uri)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("redirectUris", updated.AllowedRedirectUris)), nil
}

// disconnectApp takes an app's access away. Its id may be an address, so it comes
// in the query.
func disconnectApp(e *web.Event, user *db.UsersRow) (*web.Response, error) {
	clientID := e.Query().Value("clientId")
	if clientID == "" {
		return nil, &signin.AuthError{Code: "invalid_request"}
	}
	if err := auth.RevokeAuthorization(e.Ctx(), user.ID, clientID); err != nil {
		return nil, err
	}
	apps, err := auth.ListAuthorizedClients(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("apps", apps)), nil
}
