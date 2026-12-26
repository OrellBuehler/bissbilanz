import { json } from '@sveltejs/kit';
import { getLocalUsername } from '$lib/server/local-auth/accounts';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { securityRoute } from '$lib/server/local-auth/route';
import { disableSecondFactor, startSecondFactor } from '$lib/server/local-auth/second-factor';
import type { RequestHandler } from './$types';

/** A new secret for the authenticator app; POST to `enable` with a code turns it on. */
export const POST: RequestHandler = securityRoute(async (_event, user, session) => {
	await requireConfirmation(session);
	const account = (await getLocalUsername(user.id)) ?? user.email ?? user.name ?? user.id;
	return json(await startSecondFactor(user.id, account));
});

export const DELETE: RequestHandler = securityRoute(async (_event, user, session) => {
	await requireConfirmation(session);
	await disableSecondFactor(user.id);
	return json({ ok: true });
});
