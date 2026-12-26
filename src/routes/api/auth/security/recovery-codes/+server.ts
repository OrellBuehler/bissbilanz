import { json } from '@sveltejs/kit';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { securityRoute } from '$lib/server/local-auth/route';
import { renewRecoveryCodes } from '$lib/server/local-auth/second-factor';
import type { RequestHandler } from './$types';

/** New recovery codes; the ones handed out before stop working. */
export const POST: RequestHandler = securityRoute(async (_event, user, session) => {
	await requireConfirmation(session);
	return json({ recoveryCodes: await renewRecoveryCodes(user.id) });
});
