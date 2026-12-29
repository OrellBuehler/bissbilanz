import { json } from '@sveltejs/kit';
import { rateLimit } from '$lib/server/rate-limit';
import { confirmMerge } from '$lib/server/local-auth/pending-merge';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { secondFactorSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async ({ cookies, request }, user) => {
	rateLimit(`auth:confirm:${user.id}`, 10, 15 * 60_000);
	const { code } = await readBody(request, secondFactorSchema);
	return json({ merge: await confirmMerge(cookies, user.id, code) });
});
