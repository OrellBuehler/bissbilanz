package routes

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const (
	signupClosed = "signup_closed"
	settingsPath = "/settings/security"
)

var oidcCookies = []string{"oidc_state", "oidc_nonce", "oidc_verifier"}

var errState = errors.New("Invalid OIDC state")

func requireProvider(id string) (*signin.Provider, error) {
	provider := signin.ProviderByID(id)
	if provider == nil {
		return nil, web.Error(404, "Unknown or disabled sign-in provider")
	}
	return provider, nil
}

func login(e *web.Event) (*web.Response, error) {
	ctx := e.Ctx()
	query := e.Query()
	providerID, named := query.Get("provider")
	if !named {
		providerID = signin.DefaultProviderID()
	}
	provider, err := requireProvider(providerID)
	if err != nil {
		return nil, err
	}

	link := query.Value("link") == "1"
	if link {
		if e.Locals.User == nil || e.Locals.Session == nil {
			return nil, web.Error(401, "Sign in before connecting another account")
		}
		if err := signin.RequireConfirmation(ctx, e.Locals.Session); err != nil {
			var refused *signin.AuthError
			if errors.As(err, &refused) {
				return nil, web.Redirect(303, signin.PathFor(settingsPath+"?link_error="+refused.Code, e.Locale))
			}
			return nil, err
		}
	}

	if err := limited(e, "auth:login:", 5, api.Minute); err != nil {
		return nil, tooMany(e, err)
	}

	state, nonce, verifier := signin.NewState(), signin.NewState(), signin.NewCodeVerifier()

	returnTo := ""
	if !link {
		returnTo = auth.ReturnAddress(query.Value("redirect"))
	}
	if link || returnTo != "" || provider.FormPost {
		transaction := signin.WebTransaction{Nonce: nonce, Provider: provider.ID, Link: link, ReturnTo: returnTo}
		if link {
			transaction.UserID = e.Locals.User.ID
		}
		signin.StoreWebTransaction(state, transaction)
	}
	if !provider.FormPost {
		for i, value := range []string{state, nonce, verifier} {
			signin.SetCookie(e.Cookies, oidcCookies[i], value, 10*60, false)
		}
	}
	return nil, web.Redirect(302, signin.AuthorizeURL(provider, provider.RedirectURI, state, nonce, signin.CodeChallenge(verifier)))
}

// callbackLimit is the limit of the browser's way back from a provider.
func callbackLimit(e *web.Event) error {
	if err := limited(e, "auth:callback:", 5, api.Minute); err != nil {
		return tooMany(e, err)
	}
	return nil
}

// webSignIn signs the browser in as the provider's account and says where to go,
// returnTo being where the sign-in leads other than Today.
func webSignIn(e *web.Event, provider *signin.Provider, profile signin.Profile, refreshToken, returnTo string, status int) (*web.Response, error) {
	locale := requestLocale(e)
	user, err := signin.FindOrCreateUser(e.Ctx(), provider.ID, profile, locale)
	if errors.Is(err, signin.ErrSignupClosed) {
		var query weburl.Params
		query.Set("error", signupClosed)
		if returnTo != "" {
			query.Set("redirect", returnTo)
		}
		return nil, web.Redirect(303, signin.PathFor("/login?"+query.String(), locale))
	}
	if err != nil {
		return nil, err
	}
	result, err := signin.Complete(e, user.ID, user.Locale, signin.ByProvider,
		signin.Destination{ReturnTo: returnTo}, refreshToken)
	if err != nil {
		return nil, err
	}
	return nil, web.Redirect(status, result.Location)
}

// completeLink attaches the identity to the signed-in user and returns to
// settings with the outcome, without touching the session.
func completeLink(e *web.Event, transaction signin.WebTransaction, provider *signin.Provider, profile signin.Profile) (*web.Response, error) {
	if transaction.Provider != provider.ID || transaction.UserID == "" {
		return nil, web.Error(400, "Invalid or expired state")
	}
	err := signin.LinkIdentity(e.Ctx(), transaction.UserID, provider.ID, profile)
	if errors.Is(err, signin.ErrIdentityConflict) {
		return nil, web.Redirect(303, settingsPath+"?link_error=conflict")
	}
	if err != nil {
		return nil, err
	}
	return nil, web.Redirect(303, settingsPath+"?linked="+provider.ID)
}

func handleWebCallback(e *web.Event, providerID string) (*web.Response, error) {
	provider, err := requireProvider(providerID)
	if err != nil {
		return nil, err
	}
	query := e.Query()
	code, state := query.Value("code"), query.Value("state")
	stateSent := query.Has("state")
	if code == "" {
		return nil, web.Error(400, "Missing authorization code")
	}
	if err := callbackLimit(e); err != nil {
		return nil, err
	}
	expected, _ := e.Cookies.Get("oidc_state")
	if expected == "" || !stateSent || expected != state {
		return nil, errState
	}
	verifier, _ := e.Cookies.Get("oidc_verifier")
	nonce, _ := e.Cookies.Get("oidc_nonce")
	profile, refreshToken, err := signin.ResolveProfile(e.Ctx(), provider, code, provider.RedirectURI, verifier, nonce)
	if err != nil {
		return nil, err
	}
	for _, name := range oidcCookies {
		e.Cookies.Delete(name, web.CookieOptions{Path: "/"})
	}
	// A plain sign-in leaves no transaction behind.
	transaction, _ := signin.ConsumeWebTransaction(state)
	if transaction.Link {
		return completeLink(e, transaction, provider, profile)
	}
	return webSignIn(e, provider, profile, refreshToken, transaction.ReturnTo, 302)
}

func infomaniakCallback(e *web.Event) (*web.Response, error) {
	return handleWebCallback(e, "infomaniak")
}

func providerCallback(e *web.Event) (*web.Response, error) {
	return handleWebCallback(e, e.Params["provider"])
}

// formValue is form.get(name)?.toString().
func formValue(form web.Form, name string) string {
	found := form.Get(name)
	switch {
	case found == nil:
		return ""
	case found.File != nil:
		return "[object File]"
	}
	return found.Text
}

// joinable is what a truthy JSON value reads as in a joined string, "" for a
// falsy one.
func joinable(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case float64:
		if v != 0 {
			return js.NumberString(v)
		}
	case bool:
		if v {
			return "true"
		}
	case *js.Object:
		return "[object Object]"
	case []any:
		items := make([]string, len(v))
		for i, item := range v {
			items[i] = joinable(item)
		}
		return strings.Join(items, ",")
	}
	return ""
}

// appleName reads the display name Apple sends once, in the callback form and in
// no token.
func appleName(e *web.Event, raw string) *string {
	if raw == "" {
		return nil
	}
	parsed, err := js.Parse([]byte(raw))
	if err == nil && parsed == nil {
		err = errors.New("null has no name")
	}
	if err != nil {
		report.Error(e.Ctx(), err, report.Warning)
		return nil
	}
	object, _ := parsed.(*js.Object)
	if object == nil {
		return nil
	}
	name, _ := object.Get("name").(*js.Object)
	if name == nil {
		return nil
	}
	var parts []string
	for _, key := range []string{"firstName", "lastName"} {
		if part := joinable(name.Get(key)); part != "" {
			parts = append(parts, part)
		}
	}
	if joined := js.Trim(strings.Join(parts, " ")); joined != "" {
		return &joined
	}
	return nil
}

// formPostCallback is for providers that answer with a cross-site form POST. The
// single-use state, checked against the server's transaction, stands in for the
// state and nonce cookies such a request cannot carry.
func formPostCallback(e *web.Event) (*web.Response, error) {
	form, err := e.Form()
	if err != nil {
		return nil, err
	}
	provider, err := requireProvider(e.Params["provider"])
	if err != nil {
		return nil, err
	}
	if !provider.FormPost {
		return nil, web.Error(405, "Method not allowed")
	}
	code, state := formValue(form, "code"), formValue(form, "state")
	if code == "" || state == "" {
		return nil, web.Error(400, "Missing code or state parameter")
	}
	if err := callbackLimit(e); err != nil {
		return nil, err
	}
	transaction, found := signin.ConsumeWebTransaction(state)
	if !found || transaction.Provider != provider.ID {
		return nil, web.Error(400, "Invalid or expired state")
	}
	profile, refreshToken, err := signin.ResolveProfile(e.Ctx(), provider, code, provider.RedirectURI, "", transaction.Nonce)
	if err != nil {
		return nil, err
	}
	if profile.Name == nil {
		profile.Name = appleName(e, formValue(form, "user"))
	}
	if transaction.Link {
		return completeLink(e, transaction, provider, profile)
	}
	// 303 so the browser follows up with a GET, which carries the session cookie.
	return webSignIn(e, provider, profile, refreshToken, transaction.ReturnTo, 303)
}

// handleMobileCallback keeps its state on the server, since the app holds none
// of our cookies; the app gets a one-time code in the deep link.
func handleMobileCallback(e *web.Event, code, state string) (*web.Response, error) {
	if code == "" || state == "" {
		return nil, web.Error(400, "Missing code or state parameter")
	}
	if err := limited(e, "auth:mobile:callback:", 5, api.Minute); err != nil {
		return nil, tooMany(e, err)
	}
	pending, found := signin.ConsumePendingState(state)
	if !found {
		return nil, web.Error(400, "Invalid or expired state")
	}
	provider, err := requireProvider(pending.Provider)
	if err != nil {
		return nil, err
	}
	profile, _, err := signin.ResolveProfile(e.Ctx(), provider, code, provider.MobileRedirectURI, pending.CodeVerifier, pending.Nonce)
	if err != nil {
		return nil, err
	}
	user, err := signin.FindOrCreateUser(e.Ctx(), provider.ID, profile, "en")
	if errors.Is(err, signin.ErrSignupClosed) {
		return nil, web.Redirect(302, signin.AppCallbackURL(state, "error", signupClosed))
	}
	if err != nil {
		return nil, err
	}
	result, err := signin.Complete(e, user.ID, user.Locale, signin.ByProvider,
		signin.Destination{App: true, State: state, CodeChallenge: pending.AppCodeChallenge}, "")
	if err != nil {
		return nil, err
	}
	return nil, web.Redirect(302, result.Location)
}

func mobileCallback(e *web.Event) (*web.Response, error) {
	query := e.Query()
	return handleMobileCallback(e, query.Value("code"), query.Value("state"))
}

func mobileFormPostCallback(e *web.Event) (*web.Response, error) {
	form, err := e.Form()
	if err != nil {
		return nil, err
	}
	return handleMobileCallback(e, formValue(form, "code"), formValue(form, "state"))
}

func mobileLogin(e *web.Event) (*web.Response, error) {
	query := e.Query()
	state := query.Value("state")
	if state == "" || js.Len(state) > 128 {
		return nil, web.Error(400, "Missing or invalid state parameter")
	}
	challenge, challenged := query.Get("code_challenge")
	if challenged {
		method, named := query.Get("code_challenge_method")
		if named && method != "S256" || !auth.IsValidCodeChallengeS256(challenge) {
			return nil, web.Error(400, "Invalid code_challenge")
		}
	}
	providerID, named := query.Get("provider")
	if !named {
		providerID = signin.DefaultProviderID()
	}
	onOwnPage := providerID == signin.LocalProvider && (localAccounts() || signin.PasskeysAvailable())
	if onOwnPage && challenge == "" {
		return nil, web.Error(400, "Missing code_challenge")
	}
	provider := signin.ProviderByID(providerID)
	if provider == nil && !onOwnPage {
		return nil, web.Error(404, "Unknown or disabled sign-in provider")
	}
	if err := limited(e, "auth:mobile:", 10, api.Minute); err != nil {
		return nil, tooMany(e, err)
	}
	if provider == nil {
		id := signin.StartAppSignIn(state, challenge)
		return nil, web.Redirect(302, signin.PathFor("/login?app="+id, requestLocale(e)))
	}
	verifier, nonce := signin.NewCodeVerifier(), signin.NewState()
	signin.StorePendingState(state, signin.PendingState{CodeVerifier: verifier, Nonce: nonce, Provider: provider.ID,
		AppCodeChallenge: challenge})
	return nil, web.Redirect(302, signin.AuthorizeURL(provider, provider.MobileRedirectURI, state, nonce, signin.CodeChallenge(verifier)))
}

// tokenAnswer is what the app gets for a signed-in account.
func tokenAnswer(tokens auth.Tokens) *web.Response {
	return web.JSON(js.NewObject(
		"access_token", tokens.AccessToken,
		"refresh_token", tokens.RefreshToken,
		"token_type", "Bearer",
		"expires_in", auth.AccessTokenLifetime.Seconds(),
	))
}

// appLimit is the limit of the app's own requests, which answer in JSON.
func appLimit(e *web.Event, prefix string) (*web.Response, error) {
	err := limited(e, prefix, 10, api.Minute)
	if isRateLimit(err) {
		return api.RateLimitedResponse(e.Ctx(), err, js.NewObject("message", "Too many requests")), nil
	}
	return nil, err
}

// appBody reads a request of the app, refusing with invalid when it does not fit.
func appBody(e *web.Event, schema, invalid string) (*js.Object, error) {
	raw, err := e.JSON()
	if err != nil {
		report.Error(e.Ctx(), err, report.Warning)
		return nil, web.Error(400, "Invalid JSON body")
	}
	value, issues := zod.Parse(schema, raw)
	if issues != nil {
		return nil, web.Error(400, invalid)
	}
	parsed, _ := value.(*js.Object)
	return parsed, nil
}

func mobileToken(e *web.Event) (*web.Response, error) {
	if response, err := appLimit(e, "auth:mobile:token:"); response != nil || err != nil {
		return response, err
	}
	body, err := appBody(e, "mobileTokenRequestSchema", "Must provide either code or refresh_token")
	if err != nil {
		return nil, err
	}
	ctx := e.Ctx()
	if code, sent := body.Get("code").(string); sent {
		userID, found := signin.ConsumeOneTimeCode(code, field(body, "code_verifier"))
		if !found {
			return nil, web.Error(400, "Invalid or expired code")
		}
		tokens, err := auth.CreateAccessToken(ctx, app.DB(), userID, auth.MobileClientID, auth.FirstPartyScopes(), nil)
		if err != nil {
			return nil, err
		}
		return tokenAnswer(tokens), nil
	}
	tokens, err := auth.RefreshAccessToken(ctx, field(body, "refresh_token"), auth.MobileClientID)
	if err != nil {
		return nil, err
	}
	if tokens == nil {
		return nil, web.Error(401, "Invalid or expired refresh token")
	}
	return tokenAnswer(*tokens), nil
}

// originOf is the origin of an http or https address, "" for anything else.
func originOf(value string) string {
	u, parsed := weburl.Parse(value)
	if !parsed || !slices.Contains([]string{"http", "https"}, u.Scheme) {
		return ""
	}
	return u.Origin()
}

// appleNonce is what the identity token has to carry. With a server address the
// nonce is bound to it, so that no other server can replay the sign-in; the
// leading 0xff byte is in no UTF-8 string, which keeps the two forms apart.
func appleNonce(raw string, origin *string) string {
	data := []byte(js.ValidUTF8(raw))
	if origin != nil {
		data = slices.Concat([]byte{0xff}, []byte(js.ValidUTF8(*origin)), []byte{0}, data)
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func appleSignIn(e *web.Event) (*web.Response, error) {
	cfg := app.Config()
	if js.Trim(cfg.Apple.BundleID) == "" {
		return nil, web.Error(404, "Sign in with Apple is not configured")
	}
	if response, err := appLimit(e, "auth:mobile:apple:"); response != nil || err != nil {
		return response, err
	}
	body, err := appBody(e, "appleSignInRequestSchema", "identity_token and nonce are required")
	if err != nil {
		return nil, err
	}
	ctx := e.Ctx()
	origin := optional(body, "server_origin")
	if origin != nil {
		if own := originOf(cfg.App.URL); own == "" || originOf(*origin) != own {
			return nil, web.Error(401, "This sign-in was made for another server address")
		}
	}
	profile, err := signin.VerifyAppleIdentity(ctx, field(body, "identity_token"), appleNonce(field(body, "nonce"), origin))
	if err != nil {
		return nil, err
	}
	if profile.Name == nil {
		profile.Name = optional(body, "name")
	}
	user, err := signin.FindOrCreateUser(ctx, "apple", profile, "en")
	if errors.Is(err, signin.ErrSignupClosed) {
		return web.JSONStatus(403, js.NewObject("error", err.Error(), "code", signupClosed)), nil
	}
	if err != nil {
		return nil, err
	}
	secondFactor, err := signin.IsSecondFactorEnabled(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	if secondFactor {
		answer := js.NewObject("error", "This account asks for a second factor", "code", "two_factor_required")
		state, challenge := field(body, "state"), field(body, "code_challenge")
		if state != "" && challenge != "" {
			ticket := signin.HoldForSecondFactor(user.ID, user.Locale, "",
				signin.Destination{App: true, State: state, CodeChallenge: challenge})
			answer.Set("continue_path", "/login/verify?ticket="+ticket)
		}
		return web.JSONStatus(409, answer), nil
	}
	tokens, err := auth.CreateAccessToken(ctx, app.DB(), user.ID, auth.MobileClientID, auth.FirstPartyScopes(), nil)
	if err != nil {
		return nil, err
	}
	return tokenAnswer(tokens), nil
}
