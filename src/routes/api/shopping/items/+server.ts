import type { RequestHandler } from './$types';
import { upsertShoppingItem } from '$lib/server/shopping';
import { handleApiError, parseJsonBody, requireAuth, unwrapResult } from '$lib/server/errors';
import { respondUpdate } from '$lib/server/sync/conflict';
import { readClientEditedAt } from '$lib/server/sync/headers';

export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireAuth(locals);
		const clientEditedAt = readClientEditedAt(request);
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: 'item',
			updated: unwrapResult(await upsertShoppingItem(userId, body, clientEditedAt)),
			clientEditedAt,
			resourceName: 'Shopping item',
			status: 201
		});
	} catch (error) {
		return handleApiError(error);
	}
};
