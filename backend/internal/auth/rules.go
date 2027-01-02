package auth

import (
	"regexp"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Rules the sign-in forms and the server share.
const (
	PasswordMinLength    = 10
	PasswordMaxLength    = 256
	PasskeyNameMaxLength = 60
)

var usernamePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._@+-]{2,63}$`)

// UsernameKey is the form a username is stored and compared in.
func UsernameKey(value string) (string, bool) {
	key := js.ToLower(js.Trim(value))
	return key, usernamePattern.MatchString(key)
}

const returnMaxLength = 8192

var returnPattern = regexp.MustCompile(`^/api/oauth/authorize\?[!-~]+$`)

// ReturnAddress is where a sign-in leads other than Today: back to the request of
// an assistant that needed it. Anything else an address names is ignored ("").
func ReturnAddress(value string) string {
	if len(value) > returnMaxLength || !returnPattern.MatchString(value) {
		return ""
	}
	return value
}
