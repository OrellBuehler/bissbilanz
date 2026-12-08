import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAuth } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import {
	SwissFoodDatabaseError,
	swissFoodService,
	toSwissFoodProduct
} from '$lib/server/swiss-foods';
import { swissFoodRequest, swissUnavailableResponse } from '$lib/server/swiss-foods/http';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	try {
		const userId = requireAuth(locals);
		rateLimit(`swiss:${userId}`, 30, 60_000);
		const request = swissFoodRequest(params, url, locals.user);
		if (request instanceof Response) return request;
		const food = await swissFoodService.get(request.foodId, request.lang, { userId });
		if (!food) return json({ error: 'Food not found' }, { status: 404 });
		return json({ product: toSwissFoodProduct(food) });
	} catch (error) {
		if (error instanceof SwissFoodDatabaseError) return swissUnavailableResponse(error);
		return handleApiError(error);
	}
};
