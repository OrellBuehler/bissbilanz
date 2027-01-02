package auth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	saltRounds = 10

	AccessTokenLifetime = time.Hour

	refreshTokenLifetime = 30 * 24 * time.Hour
	authCodeLifetime     = 10 * time.Minute
	// Rotation extends a refresh token indefinitely; the family cap bounds the chain.
	RefreshFamilyLifetime = 90 * 24 * time.Hour
	// First-party apps stay signed in much longer, so their chain is capped later.
	firstPartyRefreshFamilyLifetime = 365 * 24 * time.Hour
	// A rotated refresh token presented again within this window is a retry, not reuse.
	refreshReuseGrace = time.Minute
)

// FirstPartyScopes is what the mobile apps' tokens carry.
func FirstPartyScopes() []string { return []string{ScopeAPI, ScopeAccount} }

var (
	customAppScheme = regexp.MustCompile(`^[a-z][a-z0-9+.-]*:$`)
	browserSchemes  = []string{"javascript:", "vbscript:", "data:", "blob:", "file:", "about:", "chrome:",
		"chrome-extension:", "moz-extension:", "ms-browser-extension:", "view-source:"}
	loopbackHosts  = []string{"localhost", "127.0.0.1", "[::1]"}
	codeVerifierRe = regexp.MustCompile(`^[A-Za-z0-9\-._~]{43,128}$`)
	codeChallenge  = regexp.MustCompile(`^[A-Za-z0-9\-_]{43}$`)
)

var errNoClient = errors.New("OAuth client not found")

// IsValidRedirectURIFormat allows https, loopback http and app schemes.
func IsValidRedirectURIFormat(ctx context.Context, uri string) bool {
	u, ok := weburl.Parse(uri)
	if !ok {
		report.Error(ctx, errors.New("Invalid URL"), report.Warning)
		return false
	}
	switch protocol := u.Protocol(); protocol {
	case "https:":
		return true
	case "http:":
		return slices.Contains(loopbackHosts, u.Hostname)
	default:
		return customAppScheme.MatchString(protocol) && !slices.Contains(browserSchemes, protocol)
	}
}

func IsValidCodeVerifier(v string) bool { return codeVerifierRe.MatchString(v) }

func IsValidCodeChallengeS256(v string) bool { return codeChallenge.MatchString(v) }

// VerifyPKCE compares the verifier's S256 hash with the challenge in constant time.
func VerifyPKCE(codeVerifier, challenge string) bool {
	sum := sha256.Sum256([]byte(codeVerifier))
	return subtle.ConstantTimeCompare([]byte(base64.RawURLEncoding.EncodeToString(sum[:])), []byte(challenge)) == 1
}

// GetOrCreateOAuthClient is the client a user made for themselves. The secret is
// only returned when the client is new.
func GetOrCreateOAuthClient(ctx context.Context, userID string) (*db.OauthClientsRow, string, error) {
	existing, err := clientOfUser(ctx, userID)
	if err != nil || existing != nil {
		return existing, "", err
	}
	clientID, secret := randomToken(24), randomToken(32)
	hash, err := bcrypt.GenerateFromPassword([]byte(secret), saltRounds)
	if err != nil {
		return nil, "", err
	}
	client, err := db.One[db.OauthClientsRow](ctx, app.DB(), db.InsertInto(db.OauthClients, js.NewObject(
		"userId", userID, "clientId", clientID, "clientSecretHash", string(hash))).Append(db.OauthClients.Returning()))
	return client, secret, err
}

func clientOfUser(ctx context.Context, userID string) (*db.OauthClientsRow, error) {
	return db.One[db.OauthClientsRow](ctx, app.DB(), db.F("select ? from oauth_clients where user_id = ? limit 1",
		db.OauthClients.Columns(""), userID))
}

// OAuthClient is getOAuthClient, nil when there is none.
func OAuthClient(ctx context.Context, clientID string) (*db.OauthClientsRow, error) {
	return db.One[db.OauthClientsRow](ctx, app.DB(), db.F("select ? from oauth_clients where client_id = ? limit 1",
		db.OauthClients.Columns(""), clientID))
}

// VerifyOAuthClient is the client when the secret is its own.
func VerifyOAuthClient(ctx context.Context, clientID, secret string) (*db.OauthClientsRow, error) {
	client, err := OAuthClient(ctx, clientID)
	if err != nil || client == nil || client.ClientSecretHash == nil || *client.ClientSecretHash == "" {
		return nil, err
	}
	if bcrypt.CompareHashAndPassword([]byte(*client.ClientSecretHash), []byte(secret)) != nil {
		return nil, nil
	}
	return client, nil
}

// PublicOAuthClient is the client when it needs no secret.
func PublicOAuthClient(ctx context.Context, clientID string) (*db.OauthClientsRow, error) {
	client, err := OAuthClient(ctx, clientID)
	if err != nil || client == nil || client.TokenEndpointAuthMethod != "none" {
		return nil, err
	}
	return client, nil
}

// RegenerateClientSecret also drops every token of the client.
func RegenerateClientSecret(ctx context.Context, userID string) (*db.OauthClientsRow, string, error) {
	existing, err := clientOfUser(ctx, userID)
	if err != nil {
		return nil, "", err
	}
	if existing == nil {
		return nil, "", errors.New("No OAuth client found for user")
	}
	secret := randomToken(32)
	hash, err := bcrypt.GenerateFromPassword([]byte(secret), saltRounds)
	if err != nil {
		return nil, "", err
	}
	client, err := db.One[db.OauthClientsRow](ctx, app.DB(), db.F(
		"update oauth_clients set client_secret_hash = ? where user_id = ? ?", string(hash), userID, db.OauthClients.Returning()))
	if err != nil {
		return nil, "", err
	}
	return client, secret, RevokeClientTokens(ctx, existing.ClientID)
}

func trimSlash(uri string) string { return strings.TrimSuffix(uri, "/") }

func AddAllowedRedirectURI(ctx context.Context, clientID, redirectURI string) (*db.OauthClientsRow, error) {
	client, err := OAuthClient(ctx, clientID)
	if err != nil {
		return nil, err
	}
	if client == nil {
		return nil, errNoClient
	}
	uri := trimSlash(redirectURI)
	if slices.Contains(client.AllowedRedirectUris, uri) {
		return client, nil
	}
	set := db.UpdateSet(db.OauthClients, js.NewObject("allowedRedirectUris", append(slices.Clone(client.AllowedRedirectUris), uri)))
	return db.One[db.OauthClientsRow](ctx, app.DB(), db.F("update oauth_clients set ? where client_id = ? ?",
		set, clientID, db.OauthClients.Returning()))
}

func RemoveAllowedRedirectURI(ctx context.Context, client *db.OauthClientsRow, redirectURI string) (*db.OauthClientsRow, error) {
	uri := trimSlash(redirectURI)
	left := slices.DeleteFunc(slices.Clone(client.AllowedRedirectUris), func(allowed string) bool { return allowed == uri })
	set := db.UpdateSet(db.OauthClients, js.NewObject("allowedRedirectUris", left))
	return db.One[db.OauthClientsRow](ctx, app.DB(), db.F("update oauth_clients set ? where client_id = ? ?",
		set, client.ClientID, db.OauthClients.Returning()))
}

func loopbackKey(uri string) (string, bool) {
	u, ok := weburl.Parse(uri)
	if !ok || u.Protocol() != "http:" || !slices.Contains(loopbackHosts, u.Hostname) {
		return "", false
	}
	return u.Hostname + u.Pathname + u.Search, true
}

// ValidateRedirectURI matches a registered redirect; a loopback one on any port (RFC 8252).
func ValidateRedirectURI(client *db.OauthClientsRow, redirectURI string) bool {
	uri := trimSlash(redirectURI)
	if slices.Contains(client.AllowedRedirectUris, uri) {
		return true
	}
	requested, ok := loopbackKey(uri)
	return ok && slices.ContainsFunc(client.AllowedRedirectUris, func(allowed string) bool {
		key, ok := loopbackKey(allowed)
		return ok && key == requested
	})
}

func IsLoopbackRedirectURI(uri string) bool {
	_, ok := loopbackKey(uri)
	return ok
}

func HasAuthorization(ctx context.Context, userID, clientID string) (bool, error) {
	row, err := authorization(ctx, userID, clientID)
	return row != nil, err
}

func authorization(ctx context.Context, userID, clientID string) (*db.OauthAuthorizationsRow, error) {
	return db.One[db.OauthAuthorizationsRow](ctx, app.DB(), db.F(
		"select ? from oauth_authorizations where user_id = ? and client_id = ? limit 1",
		db.OauthAuthorizations.Columns(""), userID, clientID))
}

func CreateAuthorization(ctx context.Context, userID, clientID string) (*db.OauthAuthorizationsRow, error) {
	existing, err := authorization(ctx, userID, clientID)
	if err != nil || existing != nil {
		return existing, err
	}
	return db.One[db.OauthAuthorizationsRow](ctx, app.DB(), db.InsertInto(db.OauthAuthorizations, js.NewObject(
		"userId", userID, "clientId", clientID)).Append(db.OauthAuthorizations.Returning()))
}

// CreateAuthorizationCode stores the hash of the code it returns.
func CreateAuthorizationCode(ctx context.Context, userID, clientID, redirectURI, challenge string) (string, error) {
	code := randomToken(32)
	_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.OauthAuthorizationCodes, js.NewObject(
		"code", sha256Hex(code), "clientId", clientID, "userId", userID, "redirectUri", redirectURI,
		"codeChallenge", challenge, "codeChallengeMethod", "S256", "expiresAt", clock.Now().Add(authCodeLifetime))))
	return code, err
}

// ConsumeAuthorizationCode returns the user of a code, "" when it does not hold.
// The code is spent before the verifier is looked at.
func ConsumeAuthorizationCode(ctx context.Context, code, clientID, redirectURI, codeVerifier string) (string, error) {
	row, err := db.One[db.OauthAuthorizationCodesRow](ctx, app.DB(), db.F(
		"update oauth_authorization_codes set used_at = ? where code = ? and used_at is null and expires_at > ? and client_id = ? and redirect_uri = ? ?",
		clock.Now(), sha256Hex(code), clock.Now(), clientID, redirectURI, db.OauthAuthorizationCodes.Returning()))
	if err != nil || row == nil || !VerifyPKCE(codeVerifier, row.CodeChallenge) {
		return "", err
	}
	return row.UserID, nil
}

// TokenFamily is the chain of rotations a token belongs to.
type TokenFamily struct {
	ID        string
	ExpiresAt time.Time
}

type Tokens struct {
	AccessToken, RefreshToken, UserID string
}

// CreateAccessToken issues a pair. Nil scopes take the column's default, a nil
// family starts a new one.
func CreateAccessToken(ctx context.Context, q db.Q, userID, clientID string, scopes []string, family *TokenFamily) (Tokens, error) {
	access, refresh := randomToken(32), randomToken(32)
	now := clock.Now()
	if family == nil {
		lifetime := RefreshFamilyLifetime
		if slices.Contains(scopes, ScopeAccount) {
			lifetime = firstPartyRefreshFamilyLifetime
		}
		family = &TokenFamily{NewUUID(), now.Add(lifetime)}
	}
	// A refresh token never outlives its family.
	refreshExpires := now.Add(refreshTokenLifetime)
	if family.ExpiresAt.Before(refreshExpires) {
		refreshExpires = family.ExpiresAt
	}
	values := js.NewObject("accessTokenHash", sha256Hex(access), "refreshTokenHash", sha256Hex(refresh),
		"clientId", clientID, "userId", userID, "expiresAt", now.Add(AccessTokenLifetime),
		"refreshTokenExpiresAt", refreshExpires, "familyId", family.ID, "familyExpiresAt", family.ExpiresAt)
	if scopes != nil {
		values.Set("scopes", scopes)
	}
	_, err := db.Exec(ctx, q, db.InsertInto(db.OauthTokens, values))
	return Tokens{access, refresh, userID}, err
}

func familyID(row *db.OauthTokensRow) string {
	if row.FamilyID != nil {
		return *row.FamilyID
	}
	return row.ID
}

func inFamily(id string) db.Frag { return db.F("(family_id = ? or id = ?)", id, id) }

// RevokeTokenFamilyByID deletes a chain of tokens; q may be a transaction.
func RevokeTokenFamilyByID(ctx context.Context, q db.Q, id string) error {
	_, err := db.Exec(ctx, q, db.F("delete from oauth_tokens where ?", inFamily(id)))
	return err
}

// familyMovedOn reports whether the chain went on after replayed was rotated:
// then whoever presents it does not hold the current token.
func familyMovedOn(ctx context.Context, q db.Q, replayed *db.OauthTokensRow, consumedAt time.Time) (bool, error) {
	others, err := db.All[db.OauthTokensRow](ctx, q, db.F("select ? from oauth_tokens where ? and id <> ?",
		db.OauthTokens.Columns(""), inFamily(familyID(replayed)), replayed.ID))
	return slices.ContainsFunc(others, func(other db.OauthTokensRow) bool {
		if other.RefreshTokenConsumedAt != nil {
			return !other.RefreshTokenConsumedAt.Before(consumedAt)
		}
		return other.AccessTokenUsedAt != nil
	}), err
}

// RefreshAccessToken rotates a refresh token, nil when it does not hold. The
// presented one is marked consumed rather than deleted, so that a replay is
// recognised: within the grace period it is a retry, later it is theft once
// anything issued since has been used, and the whole family goes.
func RefreshAccessToken(ctx context.Context, refreshToken, clientID string) (*Tokens, error) {
	hash := sha256Hex(refreshToken)
	now := clock.Now()
	var result *Tokens

	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		// Of two concurrent refreshes with one token exactly one gets the row back.
		row, err := db.One[db.OauthTokensRow](ctx, tx, db.F(
			"update oauth_tokens set refresh_token_consumed_at = ? where refresh_token_hash = ? and client_id = ? and refresh_token_consumed_at is null and refresh_token_expires_at > ? ?",
			now, hash, clientID, now, db.OauthTokens.Returning()))
		if err != nil {
			return err
		}
		if row == nil {
			previous, err := db.One[db.OauthTokensRow](ctx, tx, db.F(
				"select ? from oauth_tokens where refresh_token_hash = ? and client_id = ? and refresh_token_expires_at > ? limit 1 for update",
				db.OauthTokens.Columns(""), hash, clientID, now))
			if err != nil || previous == nil || previous.RefreshTokenConsumedAt == nil {
				return err
			}
			consumedAt := *previous.RefreshTokenConsumedAt
			age := now.Sub(consumedAt)
			if age > refreshReuseGrace {
				moved, err := familyMovedOn(ctx, tx, previous, consumedAt)
				if err != nil {
					return err
				}
				if moved {
					if err := RevokeTokenFamilyByID(ctx, tx, familyID(previous)); err != nil {
						return err
					}
					report.Message(ctx, "OAuth refresh token reuse detected, token family revoked", report.Warning,
						report.Tag("clientId", clientID), report.Extra("familyId", familyID(previous)),
						report.Extra("userId", previous.UserID), report.Extra("ageMs", age.Milliseconds()))
					return nil
				}
				// Retired with the old timestamp, so that presenting one of them revokes the family.
				if _, err := db.Exec(ctx, tx, db.F(
					"update oauth_tokens set refresh_token_consumed_at = ? where ? and refresh_token_consumed_at is null",
					consumedAt, inFamily(familyID(previous)))); err != nil {
					return err
				}
				if _, err := db.Exec(ctx, tx, db.F("update oauth_tokens set refresh_token_consumed_at = ? where id = ?",
					now, previous.ID)); err != nil {
					return err
				}
				report.Breadcrumb(ctx, "oauth", "Refresh token replayed with unused replacement, rotated again", false,
					map[string]any{"clientId": clientID, "ageMs": age.Milliseconds()})
			}
			row = previous
		}

		// Tokens issued before families existed get one now, capped from their issue time.
		var familyExpires time.Time
		if row.FamilyExpiresAt != nil {
			familyExpires = *row.FamilyExpiresAt
		} else {
			created := now
			if row.CreatedAt != nil {
				created = *row.CreatedAt
			}
			lifetime := RefreshFamilyLifetime
			if slices.Contains(row.Scopes, ScopeAccount) {
				lifetime = firstPartyRefreshFamilyLifetime
			}
			familyExpires = created.Add(lifetime)
		}
		if !familyExpires.After(now) {
			return nil
		}
		scopes := row.Scopes
		if scopes == nil {
			scopes = []string{}
		}
		tokens, err := CreateAccessToken(ctx, tx, row.UserID, clientID, scopes, &TokenFamily{familyID(row), familyExpires})
		if err != nil {
			return err
		}
		result = &tokens
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// AuthorizedClient is a client a user has approved.
type AuthorizedClient struct {
	ClientID   string     `json:"clientId" db:"client_id"`
	ClientName *string    `json:"clientName" db:"client_name"`
	ApprovedAt *time.Time `json:"approvedAt" db:"approved_at"`
}

func ListAuthorizedClients(ctx context.Context, userID string) ([]AuthorizedClient, error) {
	return db.All[AuthorizedClient](ctx, app.DB(), db.F(
		"select a.client_id, c.client_name, a.approved_at from oauth_authorizations a inner join oauth_clients c on a.client_id = c.client_id where a.user_id = ?",
		userID))
}

func RevokeAuthorization(ctx context.Context, userID, clientID string) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.F("delete from oauth_authorizations where user_id = ? and client_id = ?", userID, clientID)); err != nil {
			return err
		}
		_, err := db.Exec(ctx, tx, db.F("delete from oauth_tokens where client_id = ? and user_id = ?", clientID, userID))
		return err
	})
}

func RevokeClientTokens(ctx context.Context, clientID string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from oauth_tokens where client_id = ?", clientID))
	return err
}
