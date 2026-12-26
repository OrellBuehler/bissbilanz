import { json } from '@sveltejs/kit';
import { rateLimit } from '$lib/server/rate-limit';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { enableSecondFactor } from '$lib/server/local-auth/second-factor';
import { secondFactorSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async ({ request }, user, session) => {
	rateLimit(`auth:confirm:${user.id}`, 10, 15 * 60_000);
	await requireConfirmation(session);
	const { code } = await readBody(request, secondFactorSchema);
	return json({ recoveryCodes: await enableSecondFactor(user.id, code) });
});
