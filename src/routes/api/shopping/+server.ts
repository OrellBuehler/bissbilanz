import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getShoppingList } from '$lib/server/shopping';
import { handleApiError, requireAuth } from '$lib/server/errors';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		return json(await getShoppingList(requireAuth(locals)));
	} catch (error) {
		return handleApiError(error);
	}
};
