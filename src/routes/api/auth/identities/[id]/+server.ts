import { json, error } from '@sveltejs/kit';
import { unlinkIdentity, LastIdentityError } from '$lib/server/auth-account';
import { hasAccountAccess } from '$lib/server/errors';
import { AuthError } from '$lib/server/local-auth/errors';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!hasAccountAccess(locals)) throw error(403, 'This action is not available to this token');

	try {
		if (locals.session) await requireConfirmation(locals.session);
		await unlinkIdentity(locals.user.id, params.id);
	} catch (e) {
		if (e instanceof AuthError) {
			return json({ error: e.message, code: e.code }, { status: e.status });
		}
		if (e instanceof LastIdentityError) {
			throw error(409, 'Cannot disconnect the last sign-in method');
		}
		throw e;
	}

	return json({ ok: true });
};
