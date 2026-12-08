import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAuth } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import { SwissFoodDatabaseError, swissFoodService } from '$lib/server/swiss-foods';
import { adoptSwissFood } from '$lib/server/swiss-foods/adopt';
import { swissFoodRequest, swissUnavailableResponse } from '$lib/server/swiss-foods/http';

export const POST: RequestHandler = async ({ locals, params, url }) => {
	try {
		const userId = requireAuth(locals);
		rateLimit(`swiss:${userId}`, 30, 60_000);
		const request = swissFoodRequest(params, url, locals.user);
		if (request instanceof Response) return request;
		const food = await swissFoodService.get(request.foodId, request.lang, { userId });
		if (!food) return json({ error: 'Food not found' }, { status: 404 });
		const result = await adoptSwissFood(userId, food);
		if (!result.success) return handleApiError(result.error);
		return json({ food: result.data.food }, { status: result.data.created ? 201 : 200 });
	} catch (error) {
		if (error instanceof SwissFoodDatabaseError) return swissUnavailableResponse(error);
		return handleApiError(error);
	}
};
