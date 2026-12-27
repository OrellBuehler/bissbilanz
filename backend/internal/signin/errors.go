package signin

// AuthError is an expected refusal, answered as { error, code } and never reported.
type AuthError struct{ Code string }

func (e *AuthError) Error() string { return e.Code }

var authStatus = map[string]int{
	"invalid_credentials": 401, "invalid_code": 401, "invalid_request": 400, "passkey_failed": 401,
	"passkey_unknown": 401, "passkey_exists": 409, "passkey_limit": 409, "expired": 410,
	"signup_closed": 403, "username_invalid": 400, "username_taken": 409, "password_too_short": 400,
	"password_too_long": 400, "password_too_common": 400, "confirmation_required": 403,
	"last_sign_in_method": 409, "already_enabled": 409, "not_enabled": 409, "not_available": 404,
	"rate_limited": 429,
}

func (e *AuthError) Status() int { return authStatus[e.Code] }

func refuse(code string) error { return &AuthError{code} }
