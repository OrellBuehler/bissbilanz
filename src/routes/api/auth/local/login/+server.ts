import { json } from '@sveltejs/kit';
import { config } from '$lib/server/env';
import { getRequestIp } from '$lib/server/client-ip';
import { rateLimit } from '$lib/server/rate-limit';
import { verifyLocalSignIn } from '$lib/server/local-auth/accounts';
import { AuthError } from '$lib/server/local-auth/errors';
import { readBody, signInRoute } from '$lib/server/local-auth/route';
import { completeSignIn, destinationFor } from '$lib/server/local-auth/sign-in';
import { localSignInSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

const WINDOW_MS = 15 * 60_000;

export const POST: RequestHandler = signInRoute(async (event) => {
	if (!config.localAccounts.enabled) throw new AuthError('not_available');
	rateLimit(`auth:local:${getRequestIp(event)}`, 20, WINDOW_MS);

	const body = await readBody(event.request, localSignInSchema);
	const destination = destinationFor(body.app);
	// Guessing one account's password from many addresses.
	rateLimit(`auth:local:user:${body.username.trim().toLowerCase()}`, 30, WINDOW_MS);

	const user = await verifyLocalSignIn(body.username, body.password);
	return json(
		await completeSignIn({ user, method: 'password', destination, cookies: event.cookies })
	);
});
