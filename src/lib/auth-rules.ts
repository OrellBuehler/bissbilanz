/** Rules the sign-in forms and the server share. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 256;
export const PASSKEY_NAME_MAX_LENGTH = 60;

const USERNAME_RE = /^[a-z0-9][a-z0-9._@+-]{2,63}$/;

/** The form a username is stored and compared in, or null when it is not a valid one. */
export function usernameKey(value: string): string | null {
	const key = value.trim().toLowerCase();
	return USERNAME_RE.test(key) ? key : null;
}

/** Why a sign-in or a change to it was refused. The web maps each one to a message. */
export type AuthErrorCode =
	| 'invalid_credentials'
	| 'invalid_code'
	| 'invalid_request'
	| 'passkey_failed'
	| 'passkey_unknown'
	| 'passkey_exists'
	| 'passkey_limit'
	| 'expired'
	| 'signup_closed'
	| 'username_invalid'
	| 'username_taken'
	| 'password_too_short'
	| 'password_too_long'
	| 'password_too_common'
	| 'confirmation_required'
	| 'last_sign_in_method'
	| 'already_enabled'
	| 'not_enabled'
	| 'not_available'
	| 'merge_busy'
	| 'merge_admin'
	| 'rate_limited';
