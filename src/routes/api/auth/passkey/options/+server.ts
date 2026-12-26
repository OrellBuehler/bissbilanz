import { json } from '@sveltejs/kit';
import { getRequestIp } from '$lib/server/client-ip';
import { rateLimit } from '$lib/server/rate-limit';
import { passkeySignInOptions } from '$lib/server/local-auth/passkeys';
import { signInRoute } from '$lib/server/local-auth/route';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = signInRoute(async (event) => {
	rateLimit(`auth:passkey:options:${getRequestIp(event)}`, 30, 60_000);
	return json(await passkeySignInOptions());
});
