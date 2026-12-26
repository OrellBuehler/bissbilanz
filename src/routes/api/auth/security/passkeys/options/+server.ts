import { json } from '@sveltejs/kit';
import { getLocalUsername } from '$lib/server/local-auth/accounts';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { passkeyRegistrationOptions } from '$lib/server/local-auth/passkeys';
import { securityRoute } from '$lib/server/local-auth/route';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async (_event, user, session) => {
	await requireConfirmation(session);
	const account = (await getLocalUsername(user.id)) ?? user.email ?? user.name ?? 'Bissbilanz';
	return json(await passkeyRegistrationOptions(user, account));
});
