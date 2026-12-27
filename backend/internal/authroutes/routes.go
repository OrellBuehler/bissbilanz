// Package authroutes is the OAuth server's routes and its discovery documents.
package authroutes

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const maxFieldLength = 2048

var sessionCookie = regexp.MustCompile(`session=([^;]+)`)

func Routes(r *web.Router) {
	r.Handle("/api/oauth/authorize", web.Methods{GET: authorize})
	r.Handle("/api/oauth/token", web.Methods{POST: token})
	r.Handle("/authorize", web.Methods{GET: authorizeAlias})
	r.Handle("/token", web.Methods{POST: tokenAlias})
	server := web.Methods{GET: document(auth.AuthorizationServerMetadata)}
	resource := web.Methods{GET: document(auth.ProtectedResourceMetadata)}
	r.Handle("/.well-known/oauth-authorization-server", server)
	r.Handle("/.well-known/openid-configuration", server)
	r.Handle("/.well-known/oauth-protected-resource", resource)
	r.Handle("/.well-known/oauth-protected-resource/api/mcp", resource)
}

func document(build func(*weburl.URL) *js.Object) web.Handler {
	return func(e *web.Event) (*web.Response, error) { return web.JSON(build(e.URL)), nil }
}

func limited(e *web.Event, prefix string, limit int) error {
	ip, err := api.RequestIP(e)
	if err != nil {
		return err
	}
	return api.RateLimit(prefix+ip, limit, api.Minute)
}

// withQuery sets parameters as URLSearchParams.set does, one after another.
func withQuery(path string, pairs ...string) string {
	var params weburl.Params
	for i := 0; i < len(pairs); i += 2 {
		params.Set(pairs[i], pairs[i+1])
	}
	return path + "?" + params.String()
}

func oauthError(code string, detail ...string) error {
	pairs := []string{"code", code}
	if len(detail) > 0 && detail[0] != "" {
		pairs = append(pairs, "detail", detail[0])
	}
	return web.Redirect(302, withQuery("/oauth/error", pairs...))
}

func authorize(e *web.Event) (*web.Response, error) {
	ctx := e.Ctx()
	if err := limited(e, "oauth:authorize:", 30); err != nil {
		report429(e, err)
		return nil, web.Error(429, "Too many requests")
	}

	query := e.Query()
	responseType, hasResponseType := query.Get("response_type")
	clientID, redirectURI, state := query.Value("client_id"), query.Value("redirect_uri"), query.Value("state")
	challenge, method := query.Value("code_challenge"), query.Value("code_challenge_method")

	if clientID == "" || redirectURI == "" || state == "" || challenge == "" || method == "" {
		return nil, oauthError("missing_params")
	}
	if responseType != "code" {
		if !hasResponseType {
			responseType = "null"
		}
		return nil, oauthError("invalid_response_type", `Got "`+responseType+`" instead of "code"`)
	}
	if method != "S256" {
		return nil, oauthError("invalid_code_challenge_method", `Got "`+method+`"`)
	}
	if !auth.IsValidCodeChallengeS256(challenge) {
		return nil, oauthError("invalid_code_challenge")
	}
	if !auth.IsValidRedirectURIFormat(ctx, redirectURI) {
		return nil, oauthError("invalid_redirect_uri_format", redirectURI)
	}
	client, err := auth.ResolveOAuthClient(ctx, clientID)
	if err != nil {
		return nil, err
	}
	if client == nil {
		return nil, oauthError("invalid_client", clientID)
	}
	if !auth.ValidateRedirectURI(client, redirectURI) {
		return nil, oauthError("unregistered_redirect_uri", redirectURI)
	}

	login := web.Redirect(302, withQuery("/", "redirect", e.URL.Pathname+e.URL.Search))
	match := sessionCookie.FindStringSubmatch(e.Header("Cookie"))
	if match == nil {
		return nil, login
	}
	_, user, err := auth.SessionWithUser(ctx, match[1])
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, login
	}

	authorized, err := auth.HasAuthorization(ctx, user.ID, clientID)
	if err != nil {
		return nil, err
	}
	if !authorized {
		return nil, web.Redirect(302, withQuery("/oauth/consent", "client_id", clientID, "redirect_uri", redirectURI,
			"state", state, "code_challenge", challenge, "code_challenge_method", method))
	}

	code, err := auth.CreateAuthorizationCode(ctx, user.ID, clientID, redirectURI, challenge)
	if err != nil {
		return nil, err
	}
	callback, ok := weburl.Parse(redirectURI)
	if !ok {
		return nil, errInvalidURL
	}
	params := callback.Params()
	params.Set("code", code)
	params.Set("state", state)
	params.Set("iss", auth.Issuer(e.URL))
	callback.SetParams(params)
	return nil, web.Redirect(302, callback.Href())
}

func authorizeAlias(e *web.Event) (*web.Response, error) {
	return nil, web.Redirect(302, "/api/oauth/authorize"+e.URL.Search)
}

func oauthFailure(status int, code, description string) *web.Response {
	return web.JSONStatus(status, js.NewObject("error", code, "error_description", description))
}

func issued(t auth.Tokens) *web.Response {
	return web.JSON(js.NewObject("access_token", t.AccessToken, "token_type", "Bearer",
		"expires_in", int(auth.AccessTokenLifetime.Seconds()), "refresh_token", t.RefreshToken)).
		Set("Cache-Control", "no-store").Set("Pragma", "no-cache")
}

func token(e *web.Event) (*web.Response, error) {
	ctx := e.Ctx()
	if err := limited(e, "oauth:token:", 20); err != nil {
		return api.RateLimitedResponse(ctx, err, js.NewObject("error", "too_many_requests", "error_description", "Rate limit exceeded")), nil
	}
	form, err := e.Form()
	if err != nil {
		return nil, err
	}
	field := func(name string) (string, bool) {
		v, ok := form.Text(name)
		return v, ok && v != "" && js.Len(v) <= maxFieldLength
	}

	grantType, ok := form.Text("grant_type")
	if !ok || grantType == "" {
		return oauthFailure(400, "invalid_request", "Missing grant_type"), nil
	}
	if grantType != "authorization_code" && grantType != "refresh_token" {
		return oauthFailure(400, "unsupported_grant_type", "Supported grant types: authorization_code, refresh_token"), nil
	}
	clientID, hasClient := field("client_id")
	secret, hasSecret := field("client_secret")
	client := func() (bool, error) {
		if hasSecret {
			found, err := auth.VerifyOAuthClient(ctx, clientID, secret)
			return found != nil, err
		}
		found, err := auth.PublicOAuthClient(ctx, clientID)
		return found != nil, err
	}

	if grantType == "refresh_token" {
		refreshToken, ok := field("refresh_token")
		if !ok || !hasClient {
			return oauthFailure(400, "invalid_request", "Missing refresh_token or client_id"), nil
		}
		if known, err := client(); err != nil {
			return nil, err
		} else if !known {
			return oauthFailure(401, "invalid_client", "Invalid client credentials"), nil
		}
		tokens, err := auth.RefreshAccessToken(ctx, refreshToken, clientID)
		if err != nil {
			return nil, err
		}
		if tokens == nil {
			return oauthFailure(400, "invalid_grant", "Invalid or expired refresh token"), nil
		}
		return issued(*tokens), nil
	}

	code, hasCode := field("code")
	redirectURI, hasRedirect := field("redirect_uri")
	verifier, hasVerifier := field("code_verifier")
	if !hasCode || !hasRedirect || !hasClient || !hasVerifier {
		return oauthFailure(400, "invalid_request", "Missing or invalid required parameters"), nil
	}
	if !auth.IsValidCodeVerifier(verifier) {
		return oauthFailure(400, "invalid_request",
			"Invalid code_verifier. Must be 43-128 characters, unreserved characters only (RFC 7636)"), nil
	}
	if known, err := client(); err != nil {
		return nil, err
	} else if !known {
		return oauthFailure(401, "invalid_client", "Invalid client credentials"), nil
	}
	userID, err := auth.ConsumeAuthorizationCode(ctx, code, clientID, redirectURI, verifier)
	if err != nil {
		return nil, err
	}
	if userID == "" {
		return oauthFailure(400, "invalid_grant", "Invalid or expired authorization code, or PKCE verification failed"), nil
	}
	tokens, err := auth.CreateAccessToken(ctx, app.DB(), userID, clientID, nil, nil)
	if err != nil {
		return nil, err
	}
	return issued(tokens), nil
}

var escapeName = strings.NewReplacer("\n", "%0A", "\r", "%0D", `"`, "%22")

// tokenAlias forwards the form the way the original's fetch does: written out as
// multipart under the headers of the request, so a form that came urlencoded is
// read as urlencoded again and one that came multipart has the wrong boundary.
func tokenAlias(e *web.Event) (*web.Response, error) {
	form, err := e.Form()
	if err != nil {
		return nil, err
	}
	var random [16]byte
	_, _ = rand.Read(random[:])
	boundary := "----WebKitFormBoundary" + hex.EncodeToString(random[:])
	var body strings.Builder
	for _, field := range form {
		body.WriteString("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + escapeName.Replace(field.Name) + "\"")
		value := field.Text
		if field.File != nil {
			body.WriteString("; filename=\"" + escapeName.Replace(field.File.Name) + "\"\r\nContent-Type: " + field.File.Type)
			value = string(field.File.Bytes)
		}
		body.WriteString("\r\n\r\n" + value + "\r\n")
	}
	body.WriteString("--" + boundary + "--\r\n")
	return e.Fetch("POST", "/api/oauth/token", []byte(body.String())), nil
}

var errInvalidURL = errors.New("authroutes: invalid URL")

func report429(e *web.Event, err error) {
	report.Breadcrumb(e.Ctx(), "rate-limit", err.Error(), true, map[string]any{"retryAfterSeconds": api.RetryAfter(err)})
}
