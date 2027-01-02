// Package routes is /api/auth: signing in, and how an account signs in.
package routes

import (
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

const window = 15 * api.Minute

func Routes(r *web.Router) {
	r.Handle("/api/auth/callback", web.Methods{GET: infomaniakCallback})
	r.Handle("/api/auth/callback/[provider]", web.Methods{GET: providerCallback, POST: formPostCallback})
	r.Handle("/api/auth/consent", web.Methods{GET: securityRoute(describeConsent), POST: securityRoute(answerConsent)})
	r.Handle("/api/auth/identities", web.Methods{GET: identities})
	r.Handle("/api/auth/identities/[id]", web.Methods{DELETE: disconnect})
	r.Handle("/api/auth/local/login", web.Methods{POST: signInRoute(localLogin)})
	r.Handle("/api/auth/local/register", web.Methods{POST: signInRoute(register)})
	r.Handle("/api/auth/login", web.Methods{GET: login})
	r.Handle("/api/auth/logout", web.Methods{POST: logout})
	r.Handle("/api/auth/me", web.Methods{GET: me})
	r.Handle("/api/auth/mcp-client", web.Methods{GET: mcpClientRoute(mcpClient)})
	r.Handle("/api/auth/mcp-client/apps", web.Methods{DELETE: mcpClientRoute(disconnectApp)})
	r.Handle("/api/auth/mcp-client/redirect-uris", web.Methods{POST: mcpClientRoute(addRedirectURI), DELETE: mcpClientRoute(removeRedirectURI)})
	r.Handle("/api/auth/mcp-client/secret", web.Methods{POST: mcpClientRoute(newClientSecret)})
	r.Handle("/api/auth/mobile/apple", web.Methods{POST: appleSignIn})
	r.Handle("/api/auth/mobile/callback", web.Methods{GET: mobileCallback})
	r.Handle("/api/auth/mobile/callback/[provider]", web.Methods{GET: mobileCallback, POST: mobileFormPostCallback})
	r.Handle("/api/auth/mobile/login", web.Methods{GET: mobileLogin})
	r.Handle("/api/auth/mobile/token", web.Methods{POST: mobileToken})
	r.Handle("/api/auth/passkey/login", web.Methods{POST: signInRoute(passkeyLogin)})
	r.Handle("/api/auth/passkey/options", web.Methods{POST: signInRoute(passkeyOptions)})
	r.Handle("/api/auth/providers", web.Methods{GET: providers})
	r.Handle("/api/auth/second-factor", web.Methods{POST: signInRoute(secondFactor)})
	r.Handle("/api/auth/security", web.Methods{GET: securityRoute(security)})
	r.Handle("/api/auth/security/confirm", web.Methods{POST: securityRoute(confirm)})
	r.Handle("/api/auth/security/confirm/options", web.Methods{POST: securityRoute(confirmOptions)})
	r.Handle("/api/auth/security/passkeys", web.Methods{POST: securityRoute(addPasskey)})
	r.Handle("/api/auth/security/passkeys/[id]", web.Methods{PATCH: securityRoute(renamePasskey), DELETE: securityRoute(removePasskey)})
	r.Handle("/api/auth/security/passkeys/options", web.Methods{POST: securityRoute(passkeyRegistrationOptions)})
	r.Handle("/api/auth/security/password", web.Methods{PUT: securityRoute(setPassword)})
	r.Handle("/api/auth/security/recovery-codes", web.Methods{POST: securityRoute(recoveryCodes)})
	r.Handle("/api/auth/security/totp", web.Methods{POST: securityRoute(startTotp), DELETE: securityRoute(disableTotp)})
	r.Handle("/api/auth/security/totp/enable", web.Methods{POST: securityRoute(enableTotp)})
	r.Handle("/api/auth/sign-in", web.Methods{GET: signInOptions})
	r.Handle("/api/auth/test-session", web.Methods{POST: testSession})
}

// limited counts a request against prefix and the client's address.
func limited(e *web.Event, prefix string, limit int, windowMs int64) error {
	ip, err := api.RequestIP(e)
	if err != nil {
		return err
	}
	return api.RateLimit(prefix+ip, limit, windowMs)
}

func isRateLimit(err error) bool {
	var e *api.Error
	return errors.As(err, &e) && e.Status == 429
}

// tooMany turns a full window into the error page of a route that redirects,
// and leaves any other error as it is.
func tooMany(e *web.Event, err error) error {
	if !isRateLimit(err) {
		return err
	}
	report.Breadcrumb(e.Ctx(), "rate-limit", err.Error(), true, map[string]any{"retryAfterSeconds": api.RetryAfter(err)})
	return web.Error(429, "Too many requests")
}

func refusal(err *signin.AuthError) *web.Response {
	return web.JSONStatus(err.Status(), js.NewObject("error", err.Error(), "code", err.Code))
}

func ok() *web.Response { return web.JSON(js.NewObject("ok", true)) }

// signInRoute is a route of the sign-in page: refusals become { error, code }.
func signInRoute(h web.Handler) web.Handler {
	return func(e *web.Event) (*web.Response, error) {
		response, err := h(e)
		if err == nil {
			return response, nil
		}
		var refused *signin.AuthError
		if errors.As(err, &refused) {
			return refusal(refused), nil
		}
		if isRateLimit(err) {
			return api.RateLimitedResponse(e.Ctx(), err, js.NewObject("error", err.Error(), "code", "rate_limited")), nil
		}
		return api.Respond(e.Ctx(), err), nil
	}
}

// securityRoute reads or changes how the account signs in. Web sessions only:
// the proof such a change asks for is kept on the session, which a bearer token
// does not have.
func securityRoute(h func(*web.Event, *db.UsersRow, *db.SessionsRow) (*web.Response, error)) web.Handler {
	return signInRoute(func(e *web.Event) (*web.Response, error) {
		user, session := e.Locals.User, e.Locals.Session
		if user == nil || session == nil {
			return api.Unauthorized(), nil
		}
		return h(e, user, session)
	})
}

// readBody parses the JSON body against a schema.
func readBody(e *web.Event, schema string) (*js.Object, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	parsed, invalid := zod.Parse(schema, body)
	if invalid != nil {
		return nil, &signin.AuthError{Code: "invalid_request"}
	}
	object, _ := parsed.(*js.Object)
	return object, nil
}

func field(o *js.Object, name string) string {
	s, _ := o.Get(name).(string)
	return s
}

// optional is a field of a parsed body, nil when it was not sent.
func optional(o *js.Object, name string) *string {
	if s, ok := o.Get(name).(string); ok {
		return &s
	}
	return nil
}

// enabled is the configuration's local accounts switch.
func localAccounts() bool { return app.Config().LocalAccounts.Enabled }
