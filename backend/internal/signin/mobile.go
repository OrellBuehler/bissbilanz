package signin

import (
	"crypto/rand"
	"encoding/base64"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	stateTTL = 10 * time.Minute
	codeTTL  = time.Minute
	// A sign-in that ends on our own page returns to the app from a script, which
	// a browser may hold back until the person taps "Open the app". The code is
	// bound to the app's PKCE challenge, so it may wait for that tap.
	pageCodeTTL = 5 * time.Minute
)

// PendingState is a sign-in the app has sent to a provider.
type PendingState struct {
	CodeVerifier, Nonce, Provider string
	// AppCodeChallenge is "" for builds that predate PKCE.
	AppCodeChallenge string
}

type oneTimeCode struct{ userID, challenge string }

var (
	pendingStates = newTTLStore[PendingState](stateTTL)
	oneTimeCodes  = newTTLStore[oneTimeCode](codeTTL)
)

func newID() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func StorePendingState(state string, pending PendingState) { pendingStates.set(state, pending) }

func ConsumePendingState(state string) (PendingState, bool) { return pendingStates.consume(state) }

func createOneTimeCode(userID, challenge string) string {
	code := newID()
	oneTimeCodes.set(code, oneTimeCode{userID, challenge})
	return code
}

func createPageOneTimeCode(userID, challenge string) string {
	code := newID()
	ttl := codeTTL
	if challenge != "" {
		ttl = pageCodeTTL
	}
	oneTimeCodes.setFor(code, oneTimeCode{userID, challenge}, ttl)
	return code
}

// ConsumeOneTimeCode spends a code. One issued with a PKCE challenge only
// redeems with the matching verifier.
func ConsumeOneTimeCode(code, verifier string) (string, bool) {
	entry, ok := oneTimeCodes.consume(code)
	if !ok {
		return "", false
	}
	if entry.challenge != "" && (!auth.IsValidCodeVerifier(verifier) || !auth.VerifyPKCE(verifier, entry.challenge)) {
		return "", false
	}
	return entry.userID, true
}

// AppCallbackURL is the deep link that hands a finished sign-in back to the app.
func AppCallbackURL(state, key, value string) string {
	return "bissbilanz://oauth/callback?" + key + "=" + weburl.EncodeURIComponent(value) +
		"&state=" + weburl.EncodeURIComponent(state)
}
