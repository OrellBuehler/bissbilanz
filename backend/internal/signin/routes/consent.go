package routes

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

var errInvalidURL = errors.New("Invalid URL")

// consentRefusal is ConsentError: why an authorization request cannot be shown.
func consentRefusal(code string, detail ...string) *web.Response {
	body := js.NewObject("error", code)
	if len(detail) > 0 {
		body.Set("detail", detail[0])
	}
	return web.JSONStatus(400, body)
}

// consentRequest is checkedClient. A response ends the request.
func consentRequest(ctx context.Context, query *js.Object) (*db.OauthClientsRow, *weburl.URL, *web.Response, error) {
	clientID, redirectURI, method := field(query, "client_id"), field(query, "redirect_uri"), field(query, "code_challenge_method")
	client, err := auth.ResolveOAuthClient(ctx, clientID)
	switch {
	case err != nil:
		return nil, nil, nil, err
	case client == nil:
		return nil, nil, consentRefusal("invalid_client", clientID), nil
	case !auth.ValidateRedirectURI(client, redirectURI):
		return nil, nil, consentRefusal("unregistered_redirect_uri", redirectURI), nil
	case method != "S256":
		return nil, nil, consentRefusal("invalid_code_challenge_method", method), nil
	case !auth.IsValidCodeChallengeS256(field(query, "code_challenge")):
		return nil, nil, consentRefusal("invalid_code_challenge"), nil
	}
	redirect, ok := weburl.Parse(redirectURI)
	if !ok {
		return nil, nil, nil, errInvalidURL
	}
	return client, redirect, nil, nil
}

func describeConsent(e *web.Event, _ *db.UsersRow, _ *db.SessionsRow) (*web.Response, error) {
	parsed, invalid := zod.Parse("consentQuerySchema", e.Query().Object())
	if invalid != nil {
		return consentRefusal("missing_params"), nil
	}
	query, _ := parsed.(*js.Object)
	client, redirect, refused, err := consentRequest(e.Ctx(), query)
	if err != nil || refused != nil {
		return refused, err
	}
	var host any
	if id := field(query, "client_id"); auth.IsClientIDMetadataURL(id) {
		if u, ok := weburl.Parse(id); ok {
			host = u.Hostname
		}
	}
	return web.JSON(js.NewObject(
		"clientName", client.ClientName,
		"clientHost", host,
		"redirectHost", redirect.Host(),
		"loopbackRedirect", auth.IsLoopbackRedirectURI(field(query, "redirect_uri")),
	)), nil
}

func answerConsent(e *web.Event, user *db.UsersRow, _ *db.SessionsRow) (*web.Response, error) {
	ctx := e.Ctx()
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	parsed, invalid := zod.Parse("consentAnswerSchema", body)
	if invalid != nil {
		return consentRefusal("missing_params"), nil
	}
	answer, _ := parsed.(*js.Object)
	_, callback, refused, err := consentRequest(ctx, answer)
	if err != nil || refused != nil {
		return refused, err
	}
	params := callback.Params()
	if approved, _ := answer.Get("approve").(bool); approved {
		clientID := field(answer, "client_id")
		if _, err := auth.CreateAuthorization(ctx, user.ID, clientID); err != nil {
			return nil, err
		}
		code, err := auth.CreateAuthorizationCode(ctx, user.ID, clientID, field(answer, "redirect_uri"), field(answer, "code_challenge"))
		if err != nil {
			return nil, err
		}
		params.Set("code", code)
	} else {
		params.Set("error", "access_denied")
		params.Set("error_description", "User denied authorization")
	}
	params.Set("state", field(answer, "state"))
	params.Set("iss", auth.Issuer(e.URL))
	callback.SetParams(params)
	return web.JSON(js.NewObject("location", callback.Href())), nil
}
