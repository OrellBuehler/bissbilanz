import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleApiError,
	notFound,
	parseJsonBody,
	requireAuth,
	validationError
} from '$lib/server/errors';
import { getRecap, updateRecapShare } from '$lib/server/recaps';
import { recapUpdateSchema, recapYearSchema } from '$lib/server/validation/recaps';

export const GET: RequestHandler = async ({ locals, params }) => {
	try {
		const id = requireAuth(locals);
		const path = recapYearSchema.safeParse(params);
		if (!path.success) return validationError(path.error);
		const result = await getRecap({ id, isAdmin: locals.user?.isAdmin }, path.data.year);
		return result ? json(result) : notFound('Year in review');
	} catch (error) {
		return handleApiError(error);
	}
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireAuth(locals);
		const path = recapYearSchema.safeParse(params);
		if (!path.success) return validationError(path.error);
		const body = recapUpdateSchema.safeParse(await parseJsonBody(request));
		if (!body.success) return validationError(body.error);
		const saved = await updateRecapShare(userId, path.data.year, [
			...new Set(body.data.shareItems)
		]);
		return saved ? json({ shareItems: saved }) : notFound('Year in review');
	} catch (error) {
		return handleApiError(error);
	}
};
