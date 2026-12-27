package auth

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const offlineAccessScope = "offline_access"

// Issuer is the public address of the server, or the request's own.
func Issuer(u *weburl.URL) string {
	base := app.Config().App.URL
	if base == "" {
		base = u.Origin()
	}
	return strings.TrimSuffix(base, "/")
}

func AuthorizationServerMetadata(u *weburl.URL) *js.Object {
	base := Issuer(u)
	return js.NewObject(
		"issuer", base,
		"authorization_endpoint", base+"/api/oauth/authorize",
		"token_endpoint", base+"/api/oauth/token",
		"response_types_supported", []any{"code"},
		"grant_types_supported", []any{"authorization_code", "refresh_token"},
		"token_endpoint_auth_methods_supported", []any{"none", "client_secret_post"},
		"code_challenge_methods_supported", []any{"S256"},
		"client_id_metadata_document_supported", true,
		"authorization_response_iss_parameter_supported", true,
		"scopes_supported", []any{ScopeAPI, offlineAccessScope})
}

func ProtectedResourceMetadata(u *weburl.URL) *js.Object {
	base := Issuer(u)
	return js.NewObject(
		"resource", base+"/api/mcp",
		"authorization_servers", []any{base},
		"scopes_supported", []any{ScopeAPI},
		"bearer_methods_supported", []any{"header"},
		"resource_name", "Bissbilanz MCP")
}
