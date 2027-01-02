package routes

import (
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

var (
	errMissingOrigin = errors.New("Missing origin")
	errInvalidOrigin = errors.New("Invalid origin")
)

// complete ends a sign-in of the sign-in page with where the browser goes.
func complete(e *web.Event, user *db.UsersRow, method signin.Method, to signin.Destination, status int) (*web.Response, error) {
	result, err := signin.Complete(e, user.ID, user.Locale, method, to, "")
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(status, result), nil
}

func localLogin(e *web.Event) (*web.Response, error) {
	if !localAccounts() {
		return nil, &signin.AuthError{Code: "not_available"}
	}
	if err := limited(e, "auth:local:", 20, window); err != nil {
		return nil, err
	}
	body, err := readBody(e, "localSignInSchema")
	if err != nil {
		return nil, err
	}
	to, err := signin.DestinationFor(field(body, "app"), field(body, "redirect"))
	if err != nil {
		return nil, err
	}
	username := field(body, "username")
	if err := api.RateLimit("auth:local:user:"+js.ToLower(js.Trim(username)), 30, window); err != nil {
		return nil, err
	}
	user, err := signin.VerifyLocalSignIn(e.Ctx(), username, field(body, "password"))
	if err != nil {
		return nil, err
	}
	return complete(e, user, signin.ByPassword, to, 200)
}

// requestLocale is the language of the browser, en when it names none of ours.
func requestLocale(e *web.Event) string {
	if locale := signin.HeaderLocale(e.Header("Accept-Language")); locale != "" {
		return locale
	}
	return "en"
}

func register(e *web.Event) (*web.Response, error) {
	if !localAccounts() {
		return nil, &signin.AuthError{Code: "not_available"}
	}
	if err := limited(e, "auth:register:", 20, 60*api.Minute); err != nil {
		return nil, err
	}
	body, err := readBody(e, "localSignInSchema")
	if err != nil {
		return nil, err
	}
	to, err := signin.DestinationFor(field(body, "app"), field(body, "redirect"))
	if err != nil {
		return nil, err
	}
	user, err := signin.RegisterLocalAccount(e.Ctx(), field(body, "username"), field(body, "password"), requestLocale(e))
	if err != nil {
		return nil, err
	}
	return complete(e, user, signin.ByPassword, to, 201)
}

func passkeyLogin(e *web.Event) (*web.Response, error) {
	if err := limited(e, "auth:passkey:", 30, api.Minute); err != nil {
		return nil, err
	}
	body, err := readBody(e, "passkeySignInSchema")
	if err != nil {
		return nil, err
	}
	to, err := signin.DestinationFor(field(body, "app"), field(body, "redirect"))
	if err != nil {
		return nil, err
	}
	credential, _ := body.Get("passkey").(*js.Object)
	user, err := signin.VerifyPasskeySignIn(e.Ctx(), credential)
	if err != nil {
		return nil, err
	}
	return complete(e, user, signin.ByPasskey, to, 200)
}

func passkeyOptions(e *web.Event) (*web.Response, error) {
	if err := limited(e, "auth:passkey:options:", 30, api.Minute); err != nil {
		return nil, err
	}
	options, err := signin.PasskeySignInOptions()
	if err != nil {
		return nil, err
	}
	return web.JSON(options), nil
}

func secondFactor(e *web.Event) (*web.Response, error) {
	if err := limited(e, "auth:2fa:", 20, window); err != nil {
		return nil, err
	}
	body, err := readBody(e, "secondFactorSchema")
	if err != nil {
		return nil, err
	}
	result, err := signin.CompleteSecondFactor(e, field(body, "code"))
	if err != nil {
		return nil, err
	}
	return web.JSON(result), nil
}

func providers(e *web.Event) (*web.Response, error) {
	return web.JSON(js.NewObject(
		"providers", signin.EnabledProviderIDs(),
		"nativeProviders", signin.NativeProviderIDs(),
		"localAccounts", localAccounts(),
		"passkeys", signin.PasskeysAvailable(),
	)), nil
}

// signInOptions is what the sign-in pages show in this browser.
func signInOptions(e *web.Event) (*web.Response, error) {
	app_, byApp := e.Query().Get("app")
	providers := []string{}
	if !byApp {
		providers = signin.EnabledProviderIDs()
	}
	local := app.Config().LocalAccounts
	ticket, _ := e.Cookies.Get(signin.SecondFactorCookie)
	return web.JSON(js.NewObject(
		"appExpired", byApp && !signin.IsAppSignInOpen(app_),
		"providers", providers,
		"localAccounts", js.NewObject("enabled", local.Enabled, "signup", local.Signup),
		"passkeys", signin.PasskeysAvailable(),
		"secondFactor", signin.IsSecondFactorPending(ticket),
	)), nil
}

func me(e *web.Event) (*web.Response, error) {
	nobody := web.JSON(js.NewObject("user", nil))
	token, _ := e.Cookies.Get("session")
	if token == "" {
		return nobody, nil
	}
	_, user, err := auth.SessionWithUser(e.Ctx(), token)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nobody, nil
	}
	return web.JSON(js.NewObject("user", js.NewObject(
		"id", user.ID, "email", user.Email, "name", user.Name, "avatarUrl", user.AvatarURL, "isAdmin", user.IsAdmin,
	))), nil
}

func logout(e *web.Event) (*web.Response, error) {
	if err := limited(e, "auth:logout:", 5, api.Minute); err != nil {
		return nil, tooMany(e, err)
	}
	switch origin := e.Header("Origin"); {
	case origin == "":
		return nil, errMissingOrigin
	case origin != app.Config().App.URL:
		return nil, errInvalidOrigin
	}
	if token, _ := e.Cookies.Get("session"); token != "" {
		if err := auth.DeleteSession(e.Ctx(), token); err != nil {
			return nil, err
		}
	}
	e.Cookies.Delete("session", web.CookieOptions{Path: "/"})
	return nil, web.Redirect(302, "/")
}

func testSession(e *web.Event) (*web.Response, error) {
	if !app.Config().TestMode {
		return nil, web.Error(404, "Not found")
	}
	ctx := e.Ctx()
	user, err := db.One[db.UsersRow](ctx, app.DB(), db.F("select ? from users where infomaniak_sub = ?",
		db.Users.Columns(""), "playwright-test"))
	if err != nil {
		return nil, err
	}
	if user == nil {
		values := js.NewObject("infomaniakSub", "playwright-test", "email", "test@playwright.local",
			"name", "Playwright Test", "locale", "en")
		if user, err = db.One[db.UsersRow](ctx, app.DB(),
			db.InsertInto(db.Users, values).Append(db.Users.Returning())); err != nil {
			return nil, err
		}
	}
	_, token, err := auth.CreateSession(ctx, app.DB(), user.ID, "")
	if err != nil {
		return nil, err
	}
	insecure := false
	week, year := 60*60*24*7, 34560000
	e.Cookies.Set("session", token, web.CookieOptions{Path: "/", Secure: &insecure, SameSite: "Lax", MaxAge: &week})
	e.Cookies.Set("PARAGLIDE_LOCALE", "en",
		web.CookieOptions{Path: "/", MaxAge: &year, Script: true, Secure: &insecure, SameSite: "Lax"})
	return ok(), nil
}
