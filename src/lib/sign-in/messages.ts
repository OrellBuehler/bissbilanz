import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '$lib/auth-rules';
import * as m from '$lib/paraglide/messages';
import type { AuthFailure } from './client';

const MESSAGES: Record<Exclude<AuthFailure, 'cancelled'>, () => string> = {
	invalid_credentials: m.signin_error_invalid_credentials,
	invalid_code: m.signin_error_invalid_code,
	invalid_request: m.signin_error_invalid_request,
	passkey_failed: m.signin_error_passkey_failed,
	passkey_unknown: m.signin_error_passkey_unknown,
	passkey_exists: m.signin_error_passkey_exists,
	passkey_limit: m.signin_error_passkey_limit,
	expired: m.signin_error_expired,
	signup_closed: m.signin_error_signup_closed,
	username_invalid: m.signin_error_username_invalid,
	username_taken: m.signin_error_username_taken,
	password_too_short: () => m.signin_error_password_too_short({ min: PASSWORD_MIN_LENGTH }),
	password_too_long: () => m.signin_error_password_too_long({ max: PASSWORD_MAX_LENGTH }),
	password_too_common: m.signin_error_password_too_common,
	confirmation_required: m.signin_error_confirmation_required,
	last_sign_in_method: m.signin_error_last_method,
	already_enabled: m.signin_error_failed,
	not_enabled: m.signin_error_failed,
	not_available: m.signin_error_not_available,
	merge_busy: m.signin_error_merge_busy,
	merge_admin: m.signin_error_merge_admin,
	rate_limited: m.signin_error_rate_limited,
	offline: m.signin_error_offline,
	failed: m.signin_error_failed
};

/** What to tell the person, or null when they stopped it themselves. */
export function failureMessage(failure: AuthFailure): string | null {
	if (failure === 'cancelled') return null;
	// A newer server may answer with a code this page does not know yet.
	return (MESSAGES[failure] ?? MESSAGES.failed)();
}
