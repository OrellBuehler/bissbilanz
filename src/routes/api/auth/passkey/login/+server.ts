import { json } from '@sveltejs/kit';
import { getRequestIp } from '$lib/server/client-ip';
import { rateLimit } from '$lib/server/rate-limit';
import { verifyPasskeySignIn } from '$lib/server/local-auth/passkeys';
import { readBody, signInRoute } from '$lib/server/local-auth/route';
import { completeSignIn, destinationFor } from '$lib/server/local-auth/sign-in';
import { passkeySignInSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = signInRoute(async (event) => {
	rateLimit(`auth:passkey:${getRequestIp(event)}`, 30, 60_000);

	const body = await readBody(event.request, passkeySignInSchema);
	const destination = destinationFor(body.app);
	const user = await verifyPasskeySignIn(body.passkey);
	return json(
		await completeSignIn({ user, method: 'passkey', destination, cookies: event.cookies })
	);
});
