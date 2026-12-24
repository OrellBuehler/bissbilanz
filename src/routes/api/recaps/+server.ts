import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAuth } from '$lib/server/errors';
import { listRecaps } from '$lib/server/recaps';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		const id = requireAuth(locals);
		return json({ recaps: await listRecaps({ id, isAdmin: locals.user?.isAdmin }) });
	} catch (error) {
		return handleApiError(error);
	}
};
