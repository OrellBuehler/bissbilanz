package signin

import (
	"context"
	"encoding/base64"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin/webauthn"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	maxPasskeys  = 20
	challengeTTL = 5 * time.Minute
)

// ceremony is what a challenge was made for: "sign-in", "register" or "confirm",
// the latter two for one account.
type ceremony struct{ purpose, userID string }

// Keyed by the challenge itself: single use, and only good for what it was made for.
var challenges = newTTLStore[ceremony](challengeTTL)

func spendChallenge(purpose, userID string) func(string) bool {
	return func(challenge string) bool {
		found, ok := challenges.consume(challenge)
		return ok && found.purpose == purpose && (purpose == "sign-in" || found.userID == userID)
	}
}

var ipAddress = regexp.MustCompile(`^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$`)

type relyingParty struct{ id, origin string }

// theRelyingParty is the domain passkeys belong to; browsers refuse them at an IP
// address and without https.
func theRelyingParty() (relyingParty, bool) {
	u, ok := weburl.Parse(app.Config().App.URL)
	if !ok || ipAddress.MatchString(u.Hostname) || u.Scheme != "https" && u.Hostname != "localhost" {
		return relyingParty{}, false
	}
	return relyingParty{u.Hostname, u.Origin()}, true
}

func PasskeysAvailable() bool {
	_, ok := theRelyingParty()
	return ok
}

func requireRelyingParty() (relyingParty, error) {
	rp, ok := theRelyingParty()
	if !ok {
		return rp, refuse("not_available")
	}
	return rp, nil
}

func ListPasskeys(ctx context.Context, userID string) ([]db.PasskeysRow, error) {
	return db.All[db.PasskeysRow](ctx, app.DB(), db.F("select ? from passkeys where user_id = ? order by created_at, id", db.Passkeys.Columns(""), userID))
}

func descriptorsOf(passkeys []db.PasskeysRow) []webauthn.Descriptor {
	out := make([]webauthn.Descriptor, len(passkeys))
	for i, passkey := range passkeys {
		out[i] = webauthn.Descriptor{ID: passkey.CredentialID, Transports: passkey.Transports}
	}
	return out
}

func PasskeyRegistrationOptions(ctx context.Context, userID, account string) (*js.Object, error) {
	rp, err := requireRelyingParty()
	if err != nil {
		return nil, err
	}
	existing, err := ListPasskeys(ctx, userID)
	if err != nil {
		return nil, err
	}
	if len(existing) >= maxPasskeys {
		return nil, refuse("passkey_limit")
	}
	options, challenge, err := webauthn.RegistrationOptions("Bissbilanz", rp.id, []byte(userID), account, descriptorsOf(existing))
	if err != nil {
		return nil, err
	}
	challenges.set(challenge, ceremony{"register", userID})
	return options, nil
}

// passkeyFailed hides why a ceremony failed: it is the browser's or the
// visitor's doing, so it is a breadcrumb only.
func passkeyFailed(ctx context.Context, err error) error {
	if err != nil {
		report.Breadcrumb(ctx, "passkey", err.Error(), true, nil)
	}
	return refuse("passkey_failed")
}

func AddPasskey(ctx context.Context, userID string, response *js.Object, name string) (*db.PasskeysRow, error) {
	rp, err := requireRelyingParty()
	if err != nil {
		return nil, err
	}
	registration, verified, err := webauthn.VerifyRegistration(ctx, response,
		webauthn.Expected{Origin: rp.origin, RPID: rp.id, Challenge: spendChallenge("register", userID)}, nil)
	if err != nil || !verified {
		return nil, passkeyFailed(ctx, err)
	}
	var transports any
	if list, ok := registration.Transports.([]any); ok {
		values := make([]string, 0, len(list))
		for _, item := range list {
			if s, ok := item.(string); ok {
				values = append(values, s)
			}
		}
		transports = values
	}
	values := js.NewObject().
		Set("userId", userID).
		Set("credentialId", registration.CredentialID).
		Set("publicKey", base64URL(registration.PublicKey)).
		Set("counter", float64(registration.Counter)).
		Set("transports", transports).
		Set("backedUp", registration.BackedUp).
		Set("name", name)
	row, err := db.One[db.PasskeysRow](ctx, app.DB(), db.InsertInto(db.Passkeys, values).Append(db.Passkeys.Returning()))
	if db.ConstraintName(err) == "idx_passkeys_credential_id" {
		return nil, refuse("passkey_exists")
	}
	return row, err
}

// RenamePasskey gives nil when the account has no passkey of that id.
func RenamePasskey(ctx context.Context, userID, id, name string) (*db.PasskeysRow, error) {
	return db.One[db.PasskeysRow](ctx, app.DB(), db.F("update passkeys set ?", db.UpdateSet(db.Passkeys, js.NewObject().Set("name", name))).
		Append(db.F(" where id = ? and user_id = ?", id, userID), db.Passkeys.Returning()))
}

func RemovePasskey(ctx context.Context, userID, id string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from passkeys where id = ? and user_id = ?", id, userID))
	return err
}

func assertionOptions(ceremonyFor ceremony, allow []webauthn.Descriptor) (*js.Object, error) {
	rp, err := requireRelyingParty()
	if err != nil {
		return nil, err
	}
	options, challenge, err := webauthn.AuthenticationOptions(rp.id, allow)
	if err != nil {
		return nil, err
	}
	challenges.set(challenge, ceremonyFor)
	return options, nil
}

// PasskeySignInOptions asks for any passkey of this server; the passkey says who it is.
func PasskeySignInOptions() (*js.Object, error) {
	return assertionOptions(ceremony{purpose: "sign-in"}, nil)
}

func PasskeyConfirmOptions(ctx context.Context, userID string) (*js.Object, error) {
	if _, err := requireRelyingParty(); err != nil {
		return nil, err
	}
	passkeys, err := ListPasskeys(ctx, userID)
	if err != nil {
		return nil, err
	}
	return assertionOptions(ceremony{"confirm", userID}, descriptorsOf(passkeys))
}

func verifyAssertion(ctx context.Context, passkey db.PasskeysRow, response *js.Object, challenge func(string) bool) error {
	rp, err := requireRelyingParty()
	if err != nil {
		return err
	}
	assertion, verified, err := webauthn.VerifyAssertion(response,
		webauthn.Expected{Origin: rp.origin, RPID: rp.id, Challenge: challenge},
		decodeStoredKey(passkey.PublicKey), passkey.Counter)
	if err != nil || !verified {
		return passkeyFailed(ctx, err)
	}
	_, err = db.Exec(ctx, app.DB(), db.F("update passkeys set ? where id = ?", db.UpdateSet(db.Passkeys, js.NewObject().
		Set("counter", float64(assertion.Counter)).
		Set("backedUp", assertion.BackedUp).
		Set("lastUsedAt", clock.Now())), passkey.ID))
	return err
}

// VerifyPasskeySignIn gives the account the passkey belongs to.
func VerifyPasskeySignIn(ctx context.Context, response *js.Object) (*db.UsersRow, error) {
	if _, err := requireRelyingParty(); err != nil {
		return nil, err
	}
	id, _ := response.Get("id").(string)
	passkey, err := db.One[db.PasskeysRow](ctx, app.DB(), db.F("select ? from passkeys where credential_id = ?", db.Passkeys.Columns(""), id))
	if err != nil {
		return nil, err
	}
	if passkey == nil {
		return nil, refuse("passkey_unknown")
	}
	user, err := db.One[db.UsersRow](ctx, app.DB(), db.F("select ? from users where id = ?", db.Users.Columns(""), passkey.UserID))
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, refuse("passkey_unknown")
	}
	if err := verifyAssertion(ctx, *passkey, response, spendChallenge("sign-in", "")); err != nil {
		return nil, err
	}
	// Switching local accounts off closes them, whichever way they sign in.
	if !app.Config().LocalAccounts.Enabled {
		identities, err := ListIdentities(ctx, user.ID)
		if err != nil {
			return nil, err
		}
		if !slices.ContainsFunc(identities, func(i db.IdentitiesRow) bool { return i.Provider != LocalProvider }) {
			return nil, refuse("not_available")
		}
	}
	return user, nil
}

func verifyPasskeyConfirmation(ctx context.Context, userID string, response *js.Object) error {
	passkeys, err := ListPasskeys(ctx, userID)
	if err != nil {
		return err
	}
	id, _ := response.Get("id").(string)
	for _, passkey := range passkeys {
		if passkey.CredentialID == id {
			return verifyAssertion(ctx, passkey, response, spendChallenge("confirm", userID))
		}
	}
	return refuse("passkey_unknown")
}

// PasskeySummary is what the security page shows of a passkey.
func PasskeySummary(passkey db.PasskeysRow) *js.Object {
	return js.NewObject().
		Set("id", passkey.ID).
		Set("name", passkey.Name).
		Set("synced", passkey.BackedUp).
		Set("createdAt", passkey.CreatedAt).
		Set("lastUsedAt", passkey.LastUsedAt)
}

var devices = []struct {
	marks []string
	name  string
}{
	{[]string{"iPhone"}, "iPhone"},
	{[]string{"iPad"}, "iPad"},
	{[]string{"Android"}, "Android"},
	{[]string{"Macintosh", "Mac OS X"}, "Mac"},
	{[]string{"Windows"}, "Windows"},
	{[]string{"CrOS"}, "Chromebook"},
	{[]string{"Linux"}, "Linux"},
}

// DeviceName is a first name for a passkey, after the device it was made on.
func DeviceName(userAgent string) string {
	for _, device := range devices {
		if slices.ContainsFunc(device.marks, func(mark string) bool { return strings.Contains(userAgent, mark) }) {
			return device.name
		}
	}
	return "Passkey"
}

func base64URL(data []byte) string { return base64.RawURLEncoding.EncodeToString(data) }

// decodeStoredKey reads a key as it is stored. One that does not decode verifies nothing.
func decodeStoredKey(text string) []byte {
	out, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(text, "="))
	if err != nil {
		return nil
	}
	return out
}
