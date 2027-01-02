package routes

import (
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func identities(e *web.Event) (*web.Response, error) {
	if e.Locals.User == nil {
		return nil, web.Error(401, "Unauthorized")
	}
	rows, err := signin.ListIdentities(e.Ctx(), e.Locals.User.ID)
	if err != nil {
		return nil, err
	}
	list := []any{}
	for _, row := range rows {
		list = append(list, js.NewObject("id", row.ID, "provider", row.Provider, "email", row.Email, "createdAt", row.CreatedAt))
	}
	return web.JSON(js.NewObject("identities", list, "available", signin.EnabledProviderIDs())), nil
}

func disconnect(e *web.Event) (*web.Response, error) {
	if e.Locals.User == nil {
		return nil, web.Error(401, "Unauthorized")
	}
	if !api.HasAccountAccess(e) {
		return nil, web.Error(403, "This action is not available to this token")
	}
	ctx := e.Ctx()
	var err error
	if e.Locals.Session != nil {
		err = signin.RequireConfirmation(ctx, e.Locals.Session)
	}
	if err == nil {
		err = signin.UnlinkIdentity(ctx, e.Locals.User.ID, e.Params["id"])
	}
	var refused *signin.AuthError
	switch {
	case errors.As(err, &refused):
		return refusal(refused), nil
	case errors.Is(err, signin.ErrLastIdentity):
		return nil, web.Error(409, "Cannot disconnect the last sign-in method")
	case err != nil:
		return nil, err
	}
	return ok(), nil
}

func security(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	ctx := e.Ctx()
	username, err := signin.LocalUsername(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	methods, err := signin.ConfirmationMethods(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	passkeys, err := signin.ListPasskeys(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	secondFactor, err := signin.IsSecondFactorEnabled(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	codesLeft, err := signin.RecoveryCodesLeft(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	summaries := []any{}
	for _, passkey := range passkeys {
		summaries = append(summaries, signin.PasskeySummary(passkey))
	}
	return web.JSON(js.NewObject(
		"localAccounts", localAccounts(),
		"username", username,
		"passkeysAvailable", signin.PasskeysAvailable(),
		"passkeys", summaries,
		"secondFactor", js.NewObject("enabled", secondFactor, "recoveryCodesLeft", codesLeft),
		"confirmation", js.NewObject("required", len(methods) > 0 && !signin.IsFresh(session), "methods", methods),
	)), nil
}

func confirmLimit(user *db.UsersRow) error {
	return api.RateLimit("auth:confirm:"+user.ID, 10, window)
}

func confirm(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := confirmLimit(user); err != nil {
		return nil, err
	}
	body, err := readBody(e, "confirmationSchema")
	if err != nil {
		return nil, err
	}
	credential, _ := body.Get("passkey").(*js.Object)
	proof := signin.Proof{Password: optional(body, "password"), Code: optional(body, "code"), Passkey: credential}
	if err := signin.ConfirmSession(e, session, proof); err != nil {
		return nil, err
	}
	return ok(), nil
}

func confirmOptions(e *web.Event, user *db.UsersRow, _ *db.SessionsRow) (*web.Response, error) {
	options, err := signin.PasskeyConfirmOptions(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	return web.JSON(options), nil
}

// accountName is what an authenticator shows the account as.
func accountName(e *web.Event, user *db.UsersRow, fallback string) (string, error) {
	username, err := signin.LocalUsername(e.Ctx(), user.ID)
	if err != nil {
		return "", err
	}
	for _, name := range []*string{username, user.Email, user.Name} {
		if name != nil {
			return *name, nil
		}
	}
	return fallback, nil
}

func passkeyRegistrationOptions(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	account, err := accountName(e, user, "Bissbilanz")
	if err != nil {
		return nil, err
	}
	options, err := signin.PasskeyRegistrationOptions(e.Ctx(), user.ID, account)
	if err != nil {
		return nil, err
	}
	return web.JSON(options), nil
}

func addPasskey(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	body, err := readBody(e, "addPasskeySchema")
	if err != nil {
		return nil, err
	}
	credential, _ := body.Get("passkey").(*js.Object)
	added, err := signin.AddPasskey(e.Ctx(), user.ID, credential, signin.DeviceName(e.Header("User-Agent")))
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(201, js.NewObject("passkey", signin.PasskeySummary(*added))), nil
}

func renamePasskey(e *web.Event, user *db.UsersRow, _ *db.SessionsRow) (*web.Response, error) {
	id, err := api.UUID(e.Params["id"])
	if err != nil {
		return nil, err
	}
	body, err := readBody(e, "passkeyNameSchema")
	if err != nil {
		return nil, err
	}
	passkey, err := signin.RenamePasskey(e.Ctx(), user.ID, id, field(body, "name"))
	if err != nil {
		return nil, err
	}
	if passkey == nil {
		return api.NotFound("Passkey"), nil
	}
	return web.JSON(js.NewObject("passkey", signin.PasskeySummary(*passkey))), nil
}

func removePasskey(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	id, err := api.UUID(e.Params["id"])
	if err != nil {
		return nil, err
	}
	if err := signin.RemovePasskey(e.Ctx(), user.ID, id); err != nil {
		return nil, err
	}
	return ok(), nil
}

func setPassword(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	ctx := e.Ctx()
	if err := signin.RequireConfirmation(ctx, session); err != nil {
		return nil, err
	}
	body, err := readBody(e, "setPasswordSchema")
	if err != nil {
		return nil, err
	}
	username, err := signin.LocalUsername(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	switch {
	case username != nil && *username != "":
		err = signin.ChangePassword(ctx, user.ID, *username, field(body, "password"), session.ID)
	case field(body, "username") == "":
		err = &signin.AuthError{Code: "username_invalid"}
	default:
		err = signin.AddPassword(ctx, user.ID, field(body, "username"), field(body, "password"))
	}
	if err != nil {
		return nil, err
	}
	return ok(), nil
}

func codes(list []string) *web.Response {
	return web.JSON(js.NewObject("recoveryCodes", list))
}

func recoveryCodes(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	list, err := signin.RenewRecoveryCodes(e.Ctx(), user.ID)
	if err != nil {
		return nil, err
	}
	return codes(list), nil
}

func startTotp(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	account, err := accountName(e, user, user.ID)
	if err != nil {
		return nil, err
	}
	setup, err := signin.StartSecondFactor(e.Ctx(), user.ID, account)
	if err != nil {
		return nil, err
	}
	return web.JSON(setup), nil
}

func disableTotp(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	if _, err := signin.DisableSecondFactor(e.Ctx(), user.ID); err != nil {
		return nil, err
	}
	return ok(), nil
}

func enableTotp(e *web.Event, user *db.UsersRow, session *db.SessionsRow) (*web.Response, error) {
	if err := confirmLimit(user); err != nil {
		return nil, err
	}
	if err := signin.RequireConfirmation(e.Ctx(), session); err != nil {
		return nil, err
	}
	body, err := readBody(e, "secondFactorSchema")
	if err != nil {
		return nil, err
	}
	list, err := signin.EnableSecondFactor(e.Ctx(), user.ID, field(body, "code"))
	if err != nil {
		return nil, err
	}
	return codes(list), nil
}
