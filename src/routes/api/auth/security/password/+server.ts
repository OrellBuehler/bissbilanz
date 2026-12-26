import { json } from '@sveltejs/kit';
import { getDB } from '$lib/server/db';
import { addPassword, changePassword, getLocalUsername } from '$lib/server/local-auth/accounts';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { AuthError } from '$lib/server/local-auth/errors';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { setPasswordSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

/** Changes the password, or adds a username and password to an account without one. */
export const PUT: RequestHandler = securityRoute(async ({ request }, user, session) => {
	await requireConfirmation(session);
	const body = await readBody(request, setPasswordSchema);
	const username = await getLocalUsername(user.id);
	if (username) {
		await changePassword(getDB(), {
			userId: user.id,
			username,
			password: body.password,
			keepSessionId: session.id
		});
	} else {
		if (!body.username) throw new AuthError('username_invalid');
		await addPassword({ userId: user.id, username: body.username, password: body.password });
	}
	return json({ ok: true });
});
