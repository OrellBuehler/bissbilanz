package signin

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"

	"crypto/sha256"
)

// NewState makes a state or a nonce.
func NewState() string { return auth.NewUUID() }

func NewCodeVerifier() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func CodeChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// AuthorizeURL is where the browser signs in at the provider.
func AuthorizeURL(p *Provider, redirectURI, state, nonce, codeChallenge string) string {
	u, ok := weburl.Parse(p.AuthorizeEndpoint)
	if !ok {
		return p.AuthorizeEndpoint
	}
	params := u.Params()
	params.Set("client_id", p.ClientID)
	params.Set("redirect_uri", redirectURI)
	params.Set("response_type", "code")
	params.Set("scope", p.Scopes)
	params.Set("state", state)
	params.Set("nonce", nonce)
	if p.FormPost {
		params.Set("response_mode", "form_post")
	}
	if p.UsesPkce && codeChallenge != "" {
		params.Set("code_challenge", codeChallenge)
		params.Set("code_challenge_method", "S256")
	}
	u.SetParams(params)
	return u.Href()
}

// outgoing sends a request with the 10 seconds every provider gets and reads
// the answer as JSON; a status outside 2xx is an error that names what failed.
func outgoing(ctx context.Context, p *Provider, what string, r *http.Request) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	response, err := outbound.Client.Do(r.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return nil, fmt.Errorf("%s failed for %s: %d", what, p.ID, response.StatusCode)
	}
	return readJSON(response.Body)
}

func exchangeCode(ctx context.Context, p *Provider, code, redirectURI, codeVerifier string) (any, error) {
	secret, err := p.secret()
	if err != nil {
		return nil, err
	}
	body := weburl.Params{
		{Key: "grant_type", Value: "authorization_code"}, {Key: "code", Value: code}, {Key: "client_id", Value: p.ClientID},
		{Key: "client_secret", Value: secret}, {Key: "redirect_uri", Value: redirectURI},
	}
	if p.UsesPkce {
		body.Set("code_verifier", codeVerifier)
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, p.TokenEndpoint, strings.NewReader(body.String()))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return outgoing(ctx, p, "Token exchange", r)
}

func userInfo(ctx context.Context, p *Provider, accessToken string) (*js.Object, error) {
	if p.UserinfoEndpoint == "" {
		return nil, nil
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, p.UserinfoEndpoint, nil)
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+accessToken)
	v, err := outgoing(ctx, p, "User info request", r)
	object, _ := v.(*js.Object)
	return object, err
}

// ResolveProfile exchanges the code, verifies the ID token and reads who signed
// in. The second result is the provider's refresh token.
func ResolveProfile(ctx context.Context, p *Provider, code, redirectURI, codeVerifier, nonce string) (Profile, string, error) {
	none := Profile{}
	failed := func(err error, status int, message string) (Profile, string, error) {
		report.Error(ctx, err, report.Extra("providerId", p.ID))
		return none, "", web.Error(status, message)
	}
	answer, err := exchangeCode(ctx, p, code, redirectURI, codeVerifier)
	if err != nil {
		return failed(err, 500, "Failed to exchange authorization code")
	}
	if answer == nil {
		return failed(fmt.Errorf("null is not an object"), 500, "Failed to verify ID token")
	}
	tokens, _ := answer.(*js.Object)
	var idToken any
	accessToken, refreshToken := "undefined", ""
	if tokens != nil {
		idToken = tokens.Get("id_token")
		if v, ok := tokens.Lookup("access_token"); ok {
			if s, isString := v.(string); isString {
				accessToken = s
			} else {
				accessToken = string(js.AppendJSON(nil, v))
			}
		}
		refreshToken, _ = tokens.Get("refresh_token").(string)
	}
	claims, err := verifyIDToken(ctx, idToken, expectedClaims{p.Issuer, p.ClientID, nonce})
	if err != nil {
		if _, ok := err.(*joseError); ok {
			return none, "", web.Error(401, "ID token verification failed")
		}
		return failed(err, 500, "Failed to verify ID token")
	}
	info, err := userInfo(ctx, p, accessToken)
	if err != nil {
		return failed(err, 500, "Failed to fetch user info")
	}
	profile := p.mapClaims(claims, info)
	if profile.Sub == "" {
		report.Message(ctx, "Provider did not return a subject identifier", report.Extra("providerId", p.ID))
		return none, "", web.Error(500, "Provider did not return a subject identifier")
	}
	return profile, refreshToken, nil
}

// VerifyAppleIdentity checks the identity token of a native Sign in with Apple.
func VerifyAppleIdentity(ctx context.Context, token, nonce string) (Profile, error) {
	apple := providerDefs["apple"]
	claims, err := verifyIDToken(ctx, token, expectedClaims{apple.Issuer, app.Config().Apple.BundleID, nonce})
	if err != nil {
		if _, ok := err.(*joseError); ok {
			return Profile{}, web.Error(401, "Identity token verification failed")
		}
		report.Error(ctx, err)
		return Profile{}, web.Error(500, "Failed to verify identity token")
	}
	profile := apple.mapClaims(claims, nil)
	if profile.Sub == "" {
		report.Message(ctx, "Provider did not return a subject identifier", report.Extra("providerId", "apple"))
		return Profile{}, web.Error(500, "Provider did not return a subject identifier")
	}
	return profile, nil
}
