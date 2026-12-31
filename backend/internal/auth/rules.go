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
