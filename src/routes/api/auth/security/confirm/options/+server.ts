import { json } from '@sveltejs/kit';
import { passkeyConfirmOptions } from '$lib/server/local-auth/passkeys';
import { securityRoute } from '$lib/server/local-auth/route';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async (_event, user) =>
	json(await passkeyConfirmOptions(user.id))
);
