import type { AuthErrorCode } from '$lib/auth-rules';

const STATUS: Record<AuthErrorCode, number> = {
	invalid_credentials: 401,
	invalid_code: 401,
	invalid_request: 400,
	passkey_failed: 401,
	passkey_unknown: 401,
	passkey_exists: 409,
	passkey_limit: 409,
	expired: 410,
	signup_closed: 403,
	username_invalid: 400,
	username_taken: 409,
	password_too_short: 400,
	password_too_long: 400,
	password_too_common: 400,
	confirmation_required: 403,
	last_sign_in_method: 409,
	already_enabled: 409,
	not_enabled: 409,
	not_available: 404,
	merge_busy: 409,
	merge_admin: 409,
	rate_limited: 429
};

/** An expected refusal, answered as `{ error, code }` and never reported. */
export class AuthError extends Error {
	readonly status: number;

	constructor(readonly code: AuthErrorCode) {
		super(code);
		this.name = 'AuthError';
		this.status = STATUS[code];
	}
}
