import { json } from '@sveltejs/kit';
import { notFound, requireUuid } from '$lib/server/errors';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { removePasskey, renamePasskey } from '$lib/server/local-auth/passkeys';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { passkeySummary } from '$lib/server/local-auth/summary';
import { passkeyNameSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = securityRoute(async ({ params, request }, user) => {
	const id = requireUuid(params.id!);
	const { name } = await readBody(request, passkeyNameSchema);
	const passkey = await renamePasskey(user.id, id, name);
	return passkey ? json({ passkey: passkeySummary(passkey) }) : notFound('Passkey');
});

export const DELETE: RequestHandler = securityRoute(async ({ params }, user, session) => {
	await requireConfirmation(session);
	await removePasskey(user.id, requireUuid(params.id!));
	return json({ ok: true });
});
