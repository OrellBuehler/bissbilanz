import type { RequestHandler } from './$types';
import { deletePlannedMeal, updatePlannedMeal } from '$lib/server/meal-plan';
import { notFound, parseJsonBody, unwrapResult, withAuthedResource } from '$lib/server/errors';
import { isStaleDelete, respondUpdate, staleConflict } from '$lib/server/sync/conflict';
import { plannedMeals } from '$lib/server/schema';

export const PATCH: RequestHandler = withAuthedResource(
	async ({ userId, id, request, clientEditedAt }) => {
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: 'meal',
			updated: unwrapResult(await updatePlannedMeal(userId, id, body, clientEditedAt)),
			clientEditedAt,
			resourceName: 'Planned meal'
		});
	}
);

export const DELETE: RequestHandler = withAuthedResource(async ({ userId, id, clientEditedAt }) => {
	if (await isStaleDelete(plannedMeals, id, userId, clientEditedAt)) return staleConflict();
	if (!(await deletePlannedMeal(userId, id))) return notFound('Planned meal');
	return new Response(null, { status: 204 });
});
