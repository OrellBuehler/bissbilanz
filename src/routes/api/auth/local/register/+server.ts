import { json } from '@sveltejs/kit';
import { config } from '$lib/server/env';
import { detectLocale } from '$lib/server/auth-callback';
import { getRequestIp } from '$lib/server/client-ip';
import { rateLimit } from '$lib/server/rate-limit';
import { registerLocalAccount } from '$lib/server/local-auth/accounts';
import { AuthError } from '$lib/server/local-auth/errors';
import { readBody, signInRoute } from '$lib/server/local-auth/route';
import { completeSignIn, destinationFor } from '$lib/server/local-auth/sign-in';
import { localSignInSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = signInRoute(async (event) => {
	if (!config.localAccounts.enabled) throw new AuthError('not_available');
	rateLimit(`auth:register:${getRequestIp(event)}`, 20, 60 * 60_000);

	const body = await readBody(event.request, localSignInSchema);
	const destination = destinationFor(body.app);
	const user = await registerLocalAccount({
		username: body.username,
		password: body.password,
		locale: detectLocale(event.request)
	});
	return json(
		await completeSignIn({ user, method: 'password', destination, cookies: event.cookies }),
		{ status: 201 }
	);
});
