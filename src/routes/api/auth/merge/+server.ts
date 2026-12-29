import { json } from '@sveltejs/kit';
import { rateLimit } from '$lib/server/rate-limit';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { cancelMerge, completeMerge, pendingMerge } from '$lib/server/local-auth/pending-merge';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { mergeSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

/** The merge this browser started by signing in to a second account, if it is still open. */
export const GET: RequestHandler = securityRoute(async ({ cookies }, user) =>
	json({ merge: await pendingMerge(cookies, user.id) })
);

/** Moves everything of the other account into this one and deletes it. */
export const POST: RequestHandler = securityRoute(async ({ cookies, request }, user, session) => {
	rateLimit(`auth:merge:${user.id}`, 10, 15 * 60_000);
	await requireConfirmation(session);
	const { prefer } = await readBody(request, mergeSchema);
	await completeMerge(cookies, user.id, prefer);
	return json({ ok: true });
});

export const DELETE: RequestHandler = securityRoute(async ({ cookies }, user) => {
	cancelMerge(cookies, user.id);
	return json({ ok: true });
});
