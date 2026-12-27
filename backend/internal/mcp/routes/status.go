package routes

import (
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

var dottedQuad = regexp.MustCompile(`^\d{1,3}(\.\d{1,3}){3}$`)

// metadataHost is the host of a client id that is a Client ID Metadata URL
// (isClientIdMetadataUrl), else nil.
func metadataHost(clientID string) any {
	u, ok := weburl.Parse(clientID)
	if !ok || !strings.HasPrefix(clientID, "https://") || u.Username != "" || u.Password != "" ||
		u.Hash != "" || u.Href() != clientID || u.Pathname == "/" || u.Pathname == "" {
		return nil
	}
	segments := strings.Split(u.Pathname, "/")
	host := js.ToLower(u.Hostname)
	if slices.Contains(segments, ".") || slices.Contains(segments, "..") || host == "localhost" ||
		strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") ||
		strings.HasPrefix(host, "[") || dottedQuad.MatchString(host) || !strings.Contains(host, ".") {
		return nil
	}
	return u.Hostname
}

var status = api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
	clients, err := db.All[struct {
		ClientID   string  `db:"client_id"`
		ClientName *string `db:"client_name"`
	}](e.Ctx(), app.DB(), db.F(`
		select oauth_authorizations.client_id, oauth_clients.client_name from oauth_authorizations
		inner join oauth_clients on oauth_authorizations.client_id = oauth_clients.client_id
		where oauth_authorizations.user_id = ?`, userID))
	if err != nil {
		return nil, err
	}
	out := make([]any, len(clients))
	for i, c := range clients {
		name := c.ClientID
		if c.ClientName != nil {
			name = *c.ClientName
		}
		out[i] = js.NewObject("name", name, "host", metadataHost(c.ClientID))
	}
	return web.JSON(js.NewObject("connected", len(out) > 0, "clients", out)), nil
})
