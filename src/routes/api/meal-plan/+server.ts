import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listPlannedMeals, upsertPlannedMeal } from '$lib/server/meal-plan';
import { mealPlanRangeSchema } from '$lib/server/validation';
import {
	handleApiError,
	parseJsonBody,
	requireAuth,
	unwrapResult,
	validationError
} from '$lib/server/errors';
import { respondUpdate } from '$lib/server/sync/conflict';
import { readClientEditedAt } from '$lib/server/sync/headers';

export const GET: RequestHandler = async ({ locals, url }) => {
	try {
		const userId = requireAuth(locals);
		const range = mealPlanRangeSchema.safeParse({
			from: url.searchParams.get('from'),
			to: url.searchParams.get('to')
		});
		if (!range.success) return validationError(range.error);
		return json({ meals: await listPlannedMeals(userId, range.data.from, range.data.to) });
	} catch (error) {
		return handleApiError(error);
	}
};

export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireAuth(locals);
		const clientEditedAt = readClientEditedAt(request);
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: 'meal',
			updated: unwrapResult(await upsertPlannedMeal(userId, body, clientEditedAt)),
			clientEditedAt,
			resourceName: 'Planned meal',
			status: 201
		});
	} catch (error) {
		return handleApiError(error);
	}
};
