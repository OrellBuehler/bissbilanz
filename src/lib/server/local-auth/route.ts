import { json, type RequestEvent } from '@sveltejs/kit';
import type { ZodType } from 'zod';
import type { Session, User } from '../db';
import { handleApiError, parseJsonBody, rateLimitedResponse, RateLimitError } from '../errors';
import { AuthError } from './errors';

export async function readBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
	const parsed = schema.safeParse(await parseJsonBody(request));
	if (!parsed.success) throw new AuthError('invalid_request');
	return parsed.data;
}

const refusal = (err: AuthError) =>
	json({ error: err.message, code: err.code }, { status: err.status });

function failure(err: unknown): Response {
	if (err instanceof AuthError) return refusal(err);
	if (err instanceof RateLimitError) {
		return rateLimitedResponse(err, { error: err.message, code: 'rate_limited' });
	}
	return handleApiError(err);
}

/** A route of the sign-in page: refusals become `{ error, code }`. */
export function signInRoute<E extends RequestEvent>(handler: (event: E) => Promise<Response>) {
	return async (event: E): Promise<Response> => {
		try {
			return await handler(event);
		} catch (err) {
			return failure(err);
		}
	};
}

/**
 * A route that reads or changes how the account signs in. Web sessions only: the proof
 * such a change asks for is kept on the session, which a bearer token does not have.
 */
export function securityRoute<E extends RequestEvent>(
	handler: (event: E, user: User, session: Session) => Promise<Response>
) {
	return signInRoute(async (event: E) => {
		const { user, session } = event.locals;
		if (!user || !session) return json({ error: 'Unauthorized' }, { status: 401 });
		return handler(event, user, session);
	});
}
