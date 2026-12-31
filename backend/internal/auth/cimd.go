package auth

import (
	"context"
	"io"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	cimdFetchTimeout    = 10 * time.Second
	cimdMaxBytes        = 64 * 1024
	cimdCacheTTL        = time.Hour
	cimdCacheMaxEntries = 256
	maxRedirectURIs     = 20
)

// ClientMetadata is what a Client ID Metadata Document says about a client.
type ClientMetadata struct {
	ClientID              string
	ClientName, ClientURI *string
	RedirectURIs          []string
}

type cimdEntry struct {
	metadata  *ClientMetadata
	expiresAt time.Time
}

var cimdCache = struct {
	sync.Mutex
	entries map[string]cimdEntry
	// order is the insertion order, oldest first, as a JavaScript Map keeps it.
	order []string
}{entries: map[string]cimdEntry{}}

var ipv4Host = regexp.MustCompile(`^\d{1,3}(\.\d{1,3}){3}$`)

// IsClientIDMetadataURL is true for an https URL with a host name, a path, no
// credentials, no fragment and no dot segments.
func IsClientIDMetadataURL(clientID string) bool {
	if !strings.HasPrefix(clientID, "https://") {
		return false
	}
	u, ok := weburl.Parse(clientID)
	if !ok || u.Protocol() != "https:" || u.Username != "" || u.Password != "" || len(u.Hash) > 1 ||
		u.Href() != clientID || u.Pathname == "/" || u.Pathname == "" {
		return false
	}
	for segment := range strings.SplitSeq(u.Pathname, "/") {
		if segment == "." || segment == ".." {
			return false
		}
	}
	return isPublicHostname(u.Hostname)
}

func isPublicHostname(hostname string) bool {
	host := js.ToLower(hostname)
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") ||
		strings.HasPrefix(host, "[") || ipv4Host.MatchString(host) {
		return false
	}
	return strings.Contains(host, ".")
}

func optionalString(v any, max int) *string {
	s, ok := v.(string)
	if !ok || s == "" {
		return nil
	}
	s = js.Slice(s, 0, max)
	return &s
}

func includesOrAbsent(doc *js.Object, key, required string) bool {
	v, present := doc.Lookup(key)
	if !present {
		return true
	}
	list, ok := v.([]any)
	return ok && slices.Contains(list, any(required))
}

// ParseClientIDMetadata is nil for a document that does not describe this client.
func ParseClientIDMetadata(ctx context.Context, clientID string, body any) *ClientMetadata {
	doc, ok := body.(*js.Object)
	if !ok {
		return nil
	}
	if id, _ := doc.Lookup("client_id"); id != clientID {
		return nil
	}
	list := doc.Get("redirect_uris")
	uris, ok := list.([]any)
	if !ok || len(uris) == 0 || len(uris) > maxRedirectURIs {
		return nil
	}
	redirects := make([]string, len(uris))
	for i, v := range uris {
		uri, ok := v.(string)
		if !ok || !IsValidRedirectURIFormat(ctx, uri) {
			return nil
		}
		redirects[i] = trimSlash(uri)
	}
	_, listed := doc.Lookup("token_endpoint_auth_methods_supported")
	legacy, present := doc.Lookup("token_endpoint_auth_method")
	if !listed && present && legacy != "none" {
		return nil
	}
	if !includesOrAbsent(doc, "token_endpoint_auth_methods_supported", "none") {
		return nil
	}
	if !includesOrAbsent(doc, "grant_types", "authorization_code") || !includesOrAbsent(doc, "response_types", "code") {
		return nil
	}
	name := doc.Get("client_name")
	uri := doc.Get("client_uri")
	return &ClientMetadata{clientID, optionalString(name, 256), optionalString(uri, 2048), redirects}
}

func fetchClientIDMetadata(ctx context.Context, clientID string) (*ClientMetadata, error) {
	u, _ := weburl.Parse(clientID)
	addresses, err := outbound.LookupPublic(ctx, u.Hostname)
	if err != nil || len(addresses) == 0 {
		return nil, err
	}

	// All connection attempts and the body share one deadline.
	deadline, cancel := context.WithTimeout(ctx, cimdFetchTimeout)
	defer cancel()
	var response *http.Response
	for _, address := range addresses {
		if err := deadline.Err(); err != nil {
			return nil, err
		}
		if response, err = outbound.GetPinned(deadline, clientID, address, "application/json"); err == nil {
			break
		}
	}
	if response == nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return nil, nil
	}
	// Number(null) is 0, so a missing header passes like a small one.
	if length := js.ParseNumber(response.Header.Get("Content-Length")); !math.IsNaN(length) && !math.IsInf(length, 0) && length > cimdMaxBytes {
		return nil, nil
	}
	// No text of at most cimdMaxBytes UTF-16 units takes more than three bytes each.
	raw, err := io.ReadAll(io.LimitReader(response.Body, 3*cimdMaxBytes+4))
	if err != nil {
		return nil, err
	}
	text := js.DecodeText(raw)
	if len(raw) > 3*cimdMaxBytes+3 || js.Len(text) > cimdMaxBytes {
		return nil, nil
	}
	body, err := js.Parse([]byte(text))
	if err != nil {
		report.Error(ctx, err, report.Warning, report.Tag("cimd", clientID))
		return nil, nil
	}
	return ParseClientIDMetadata(ctx, clientID, body), nil
}

// ResolveClientIDMetadata fetches and caches the document a client id points to.
func ResolveClientIDMetadata(ctx context.Context, clientID string) *ClientMetadata {
	if !IsClientIDMetadataURL(clientID) {
		return nil
	}
	cimdCache.Lock()
	cached, ok := cimdCache.entries[clientID]
	cimdCache.Unlock()
	if ok && cached.expiresAt.After(clock.Now()) {
		return cached.metadata
	}

	metadata, err := fetchClientIDMetadata(ctx, clientID)
	if err != nil {
		report.Error(ctx, err, report.Warning, report.Tag("cimd", clientID))
		return nil
	}
	if metadata == nil {
		return nil
	}

	cimdCache.Lock()
	defer cimdCache.Unlock()
	if len(cimdCache.entries) >= cimdCacheMaxEntries {
		delete(cimdCache.entries, cimdCache.order[0])
		cimdCache.order = cimdCache.order[1:]
	}
	if _, ok := cimdCache.entries[clientID]; !ok {
		cimdCache.order = append(cimdCache.order, clientID)
	}
	cimdCache.entries[clientID] = cimdEntry{metadata, clock.Now().Add(cimdCacheTTL)}
	return metadata
}

func upsertClientMetadata(ctx context.Context, m *ClientMetadata) (*db.OauthClientsRow, error) {
	return db.One[db.OauthClientsRow](ctx, app.DB(), db.InsertInto(db.OauthClients, js.NewObject(
		"userId", nil, "clientId", m.ClientID, "clientSecretHash", nil, "clientName", m.ClientName,
		"allowedRedirectUris", m.RedirectURIs, "tokenEndpointAuthMethod", "none")).
		Append(db.F(" on conflict (client_id) do update set client_name = ?, allowed_redirect_uris = ?, token_endpoint_auth_method = 'none', client_secret_hash = null",
			m.ClientName, m.RedirectURIs), db.OauthClients.Returning()))
}

// ResolveOAuthClient looks a client up for an authorization request: a metadata
// URL is fetched and stored, anything else must be registered.
func ResolveOAuthClient(ctx context.Context, clientID string) (*db.OauthClientsRow, error) {
	if IsClientIDMetadataURL(clientID) {
		metadata := ResolveClientIDMetadata(ctx, clientID)
		if metadata == nil {
			return nil, nil
		}
		return upsertClientMetadata(ctx, metadata)
	}
	return OAuthClient(ctx, clientID)
}
