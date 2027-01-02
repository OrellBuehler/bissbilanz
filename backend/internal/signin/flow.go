package signin

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const (
	signInTTL          = 10 * time.Minute
	maxCodeAttempts    = 5
	SecondFactorCookie = "signin_2fa"
)

var errInvalidURL = errors.New("Invalid URL")

// Destination is where a sign-in ends: a cookie in this browser, which then goes
// to ReturnTo or Today, or with App a one-time code for the app.
type Destination struct {
	App                  bool
	State, CodeChallenge string
	ReturnTo             string
}

type appSignIn struct{ state, codeChallenge string }

type pendingSignIn struct {
	userID       string
	locale       *string
	refreshToken string
	destination  Destination
	attempts     int
}

// Result is where the browser goes. External marks the app's deep link.
type Result struct {
	Location string `json:"location"`
	External bool   `json:"external"`
}

var (
	appSignIns     = newTTLStore[appSignIn](signInTTL)
	pendingSignIns = newTTLStore[*pendingSignIn](signInTTL)
	attemptsMu     sync.Mutex
)

func pathFor(path string, locale *string) string {
	if locale != nil && *locale == "de" {
		return "/de" + path
	}
	return path
}

// StartAppSignIn starts a sign-in the app opened on our own page.
func StartAppSignIn(state, codeChallenge string) string {
	id := newID()
	appSignIns.set(id, appSignIn{state, codeChallenge})
	return id
}

func IsAppSignInOpen(id string) bool {
	_, ok := appSignIns.peek(id)
	return ok
}

// DestinationFor is what a request of the sign-in page names: id is the sign-in an
// app opened, "" being the browser, and redirect the one in the page's address.
func DestinationFor(id, redirect string) (Destination, error) {
	if id == "" {
		return Destination{ReturnTo: auth.ReturnAddress(redirect)}, nil
	}
	found, ok := appSignIns.peek(id)
	if !ok {
		return Destination{}, refuse("expired")
	}
	return Destination{App: true, State: found.state, CodeChallenge: found.codeChallenge}, nil
}

// SetCookie is how the sign-in cookies are written.
func SetCookie(c *web.Cookies, name, value string, maxAge int, script bool) {
	c.Set(name, value, web.CookieOptions{Path: "/", Secure: &app.Config().App.SecureCookies, SameSite: "Lax",
		MaxAge: &maxAge, Script: script})
}

func startSession(e *web.Event, userID string, locale *string, refreshToken string) error {
	_, token, err := auth.CreateSession(e.Ctx(), app.DB(), userID, refreshToken)
	if err != nil {
		return err
	}
	SetCookie(e.Cookies, "session", token, 60*60*24*7, false)
	language := "en"
	if locale != nil && *locale != "" {
		language = *locale
	}
	// Paraglide reads this one in the browser.
	SetCookie(e.Cookies, "PARAGLIDE_LOCALE", language, 34560000, true)
	return nil
}

// finish ends a sign-in; onPage is whether the browser is on our own page now,
// not in a provider's redirect.
func finish(e *web.Event, userID string, locale *string, refreshToken string, to Destination, onPage bool) (Result, error) {
	if to.App {
		create := createOneTimeCode
		if onPage {
			create = createPageOneTimeCode
		}
		return Result{AppCallbackURL(to.State, "code", create(userID, to.CodeChallenge)), true}, nil
	}
	if err := startSession(e, userID, locale, refreshToken); err != nil {
		return Result{}, err
	}
	if to.ReturnTo != "" {
		return Result{to.ReturnTo, false}, nil
	}
	return Result{pathFor("/home", locale), false}, nil
}

// HoldForSecondFactor remembers a sign-in that still owes its second factor.
func HoldForSecondFactor(userID string, locale *string, refreshToken string, to Destination) string {
	ticket := newID()
	pendingSignIns.set(ticket, &pendingSignIn{userID: userID, locale: locale, refreshToken: refreshToken, destination: to})
	return ticket
}

// SetSecondFactorCookie puts the ticket of a waiting sign-in in this browser.
func SetSecondFactorCookie(c *web.Cookies, ticket string) {
	SetCookie(c, SecondFactorCookie, ticket, int(signInTTL.Seconds()), false)
}

// IsSecondFactorPending is whether a sign-in waits for its code in this browser.
func IsSecondFactorPending(ticket string) bool {
	if ticket == "" {
		return false
	}
	_, ok := pendingSignIns.peek(ticket)
	return ok
}

// Method is how the first factor was given.
type Method int

const (
	ByProvider Method = iota
	ByPassword
	ByPasskey
)

// Complete is where every sign-in ends once the first factor is right. Accounts
// with two-factor sign-in get the page that asks for the code, however they came,
// unless they used a passkey, which already is two factors.
func Complete(e *web.Event, userID string, locale *string, method Method, to Destination, refreshToken string) (Result, error) {
	if method != ByPasskey {
		enabled, err := IsSecondFactorEnabled(e.Ctx(), userID)
		if err != nil {
			return Result{}, err
		}
		if enabled {
			SetSecondFactorCookie(e.Cookies, HoldForSecondFactor(userID, locale, refreshToken, to))
			return Result{pathFor("/login/verify", locale), false}, nil
		}
	}
	return finish(e, userID, locale, refreshToken, to, method != ByProvider)
}

// CompleteSecondFactor takes the code of a waiting sign-in; five tries end it.
func CompleteSecondFactor(e *web.Event, code string) (Result, error) {
	ctx := e.Ctx()
	ticket, _ := e.Cookies.Get(SecondFactorCookie)
	var pending *pendingSignIn
	if ticket != "" {
		pending, _ = pendingSignIns.peek(ticket)
	}
	if pending == nil {
		return Result{}, refuse("expired")
	}
	attemptsMu.Lock()
	pending.attempts++
	attempt := pending.attempts
	attemptsMu.Unlock()
	if attempt > maxCodeAttempts {
		return Result{}, refuse("expired")
	}
	// Someone who has the password could start over again and again.
	if err := api.RateLimit("auth:2fa:user:"+pending.userID, 15, 60*api.Minute); err != nil {
		return Result{}, err
	}
	ok, err := verifySecondFactor(context.WithoutCancel(ctx), pending.userID, code)
	if err != nil {
		return Result{}, err
	}
	if !ok {
		attemptsMu.Lock()
		last := pending.attempts >= maxCodeAttempts
		attemptsMu.Unlock()
		if !last {
			return Result{}, refuse("invalid_code")
		}
		pendingSignIns.consume(ticket)
		e.Cookies.Delete(SecondFactorCookie, web.CookieOptions{Path: "/"})
		return Result{}, refuse("expired")
	}
	// Two requests with two valid codes: only the first gets the session.
	if _, won := pendingSignIns.consume(ticket); !won {
		return Result{}, refuse("expired")
	}
	e.Cookies.Delete(SecondFactorCookie, web.CookieOptions{Path: "/"})
	return finish(e, pending.userID, pending.locale, pending.refreshToken, pending.destination, true)
}
