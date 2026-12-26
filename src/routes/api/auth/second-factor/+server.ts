import { json } from '@sveltejs/kit';
import { getRequestIp } from '$lib/server/client-ip';
import { rateLimit } from '$lib/server/rate-limit';
import { readBody, signInRoute } from '$lib/server/local-auth/route';
import { completeSecondFactor } from '$lib/server/local-auth/sign-in';
import { secondFactorSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = signInRoute(async (event) => {
	rateLimit(`auth:2fa:${getRequestIp(event)}`, 20, 15 * 60_000);
	const { code } = await readBody(event.request, secondFactorSchema);
	return json(await completeSecondFactor(event.cookies, code));
});
