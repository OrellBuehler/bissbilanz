import * as Sentry from '@sentry/sveltekit';

/**
 * Sets attributes on the request's root span, the one Sentry lists as the
 * transaction, so traces can be filtered and grouped by them. Tags set with
 * `Sentry.setTag` only reach error events. Does nothing outside a traced request.
 */
export function annotateRequestSpan(attributes: Record<string, string>): void {
	const span = Sentry.getActiveSpan();
	if (!span) return;
	Sentry.getRootSpan(span).setAttributes(attributes);
}

export type ClientIdentity = 'browser' | 'api' | 'browser_rejected' | 'api_rejected' | 'signed_out';

/**
 * How an API request identified itself: with a session cookie (`browser`) or a
 * bearer token (`api`). Tells a signed-out client from one whose token or session
 * the server no longer accepts, which a 401 alone does not.
 *
 * Sentry replaces an attribute with "[Filtered]" when its name or its value holds
 * a word such as auth, token, bearer, session or credential, so none may appear here.
 */
export function clientIdentity(request: {
	hasSession: boolean;
	hasUser: boolean;
	sentBearer: boolean;
	sentSessionCookie: boolean;
}): ClientIdentity {
	if (request.hasSession) return 'browser';
	if (request.hasUser) return 'api';
	if (request.sentBearer) return 'api_rejected';
	if (request.sentSessionCookie) return 'browser_rejected';
	return 'signed_out';
}
