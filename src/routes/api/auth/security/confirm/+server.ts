import { json } from '@sveltejs/kit';
import { rateLimit } from '$lib/server/rate-limit';
import { confirmSession } from '$lib/server/local-auth/confirmation';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { confirmationSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async ({ request }, user, session) => {
	rateLimit(`auth:confirm:${user.id}`, 10, 15 * 60_000);
	await confirmSession(session, await readBody(request, confirmationSchema));
	return json({ ok: true });
});
