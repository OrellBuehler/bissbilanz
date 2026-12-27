import type { RequestHandler } from './$types';
import { deleteShoppingItem, updateShoppingItem } from '$lib/server/shopping';
import { notFound, parseJsonBody, unwrapResult, withAuthedResource } from '$lib/server/errors';
import { isStaleDelete, respondUpdate, staleConflict } from '$lib/server/sync/conflict';
import { shoppingItems } from '$lib/server/schema';

export const PATCH: RequestHandler = withAuthedResource(
	async ({ userId, id, request, clientEditedAt }) => {
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: 'item',
			updated: unwrapResult(await updateShoppingItem(userId, id, body, clientEditedAt)),
			clientEditedAt,
			resourceName: 'Shopping item'
		});
	}
);

export const DELETE: RequestHandler = withAuthedResource(async ({ userId, id, clientEditedAt }) => {
	if (await isStaleDelete(shoppingItems, id, userId, clientEditedAt)) return staleConflict();
	if (!(await deleteShoppingItem(userId, id))) return notFound('Shopping item');
	return new Response(null, { status: 204 });
});
