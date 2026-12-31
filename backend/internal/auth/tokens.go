package auth

import (
	"context"
	"errors"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var errShortToken = errors.New("auth: encrypted token is too short")

const (
	// ScopeAPI lets a bearer token act on the REST API and MCP.
	ScopeAPI = "mcp:access"
	// ScopeAccount lets it delete, export or import the account.
	ScopeAccount = "account:manage"
	// ScopeWidgets lets it read the widget summary and nothing else.
	ScopeWidgets = "widgets:read"

	MobileClientID = "bissbilanz-mobile"

	consumedTokenRetention = 7 * 24 * time.Hour
)

type AccessToken struct {
	UserID, ClientID, FamilyID string
	Scopes                     []string
}

// ValidateAccessToken is validateAccessToken: nil when unknown, expired or rotated away.
func ValidateAccessToken(ctx context.Context, token string) (*AccessToken, error) {
	now := clock.Now()
	row, err := db.One[db.OauthTokensRow](ctx, app.DB(), db.F(
		"select ? from oauth_tokens where access_token_hash = ? and expires_at > ? and refresh_token_consumed_at is null limit 1",
		db.OauthTokens.Columns(""), sha256Hex(token), now))
	if err != nil || row == nil {
		return nil, err
	}
	if row.AccessTokenUsedAt == nil {
		if _, err := db.Exec(ctx, app.DB(), db.F(
			"update oauth_tokens set access_token_used_at = ? where id = ? and access_token_used_at is null", now, row.ID)); err != nil {
			return nil, err
		}
	}
	family := row.ID
	if row.FamilyID != nil {
		family = *row.FamilyID
	}
	return &AccessToken{row.UserID, row.ClientID, family, row.Scopes}, nil
}

// CleanupExpiredOAuthData drops tokens whose refresh token has expired too.
func CleanupExpiredOAuthData(ctx context.Context) error {
	now := clock.Now()
	for _, stmt := range []db.Frag{
		db.F("delete from oauth_tokens where expires_at < ? and (refresh_token_expires_at is null or refresh_token_expires_at < ?)", now, now),
		db.F("delete from oauth_tokens where refresh_token_consumed_at < ?", now.Add(-consumedTokenRetention)),
		db.F("delete from oauth_authorization_codes where expires_at < ?", now),
	} {
		if _, err := db.Exec(ctx, app.DB(), stmt); err != nil {
			return err
		}
	}
	return nil
}

// EnsureMobileClient registers the OAuth client of the apps on a new database.
func EnsureMobileClient(ctx context.Context) error {
	existing, err := db.One[string](ctx, app.DB(), db.F("select client_id from oauth_clients where client_id = ? limit 1", MobileClientID))
	if err != nil || existing != nil {
		return err
	}
	_, err = db.Exec(ctx, app.DB(), db.InsertInto(db.OauthClients, js.NewObject(
		"clientId", MobileClientID, "clientName", "Bissbilanz Mobile",
		"tokenEndpointAuthMethod", "none", "allowedRedirectUris", []string{})))
	return err
}
