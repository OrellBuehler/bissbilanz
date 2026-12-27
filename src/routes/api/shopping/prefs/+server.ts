import type { RequestHandler } from './$types';
import { setShoppingPref } from '$lib/server/shopping';
import { handleApiError, parseJsonBody, requireAuth, unwrapResult } from '$lib/server/errors';
import { respondUpdate } from '$lib/server/sync/conflict';
import { readClientEditedAt } from '$lib/server/sync/headers';

export const PUT: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireAuth(locals);
		const clientEditedAt = readClientEditedAt(request);
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: 'pref',
			updated: unwrapResult(await setShoppingPref(userId, body, clientEditedAt)),
			clientEditedAt,
			resourceName: 'Shopping preference'
		});
	} catch (error) {
		return handleApiError(error);
	}
};
