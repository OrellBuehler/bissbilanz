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

export type RequestCredential =
	'session' | 'bearer' | 'session_rejected' | 'bearer_rejected' | 'none';

/**
 * How an API request identified itself. Tells a signed-out client (`none`) from
 * one whose token or session the server no longer accepts, which a 401 alone
 * does not.
 */
export function requestCredential(request: {
	hasSession: boolean;
	hasUser: boolean;
	sentBearer: boolean;
	sentSessionCookie: boolean;
}): RequestCredential {
	if (request.hasSession) return 'session';
	if (request.hasUser) return 'bearer';
	if (request.sentBearer) return 'bearer_rejected';
	if (request.sentSessionCookie) return 'session_rejected';
	return 'none';
}
