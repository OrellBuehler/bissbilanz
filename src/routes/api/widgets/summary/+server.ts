import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAuth, requireDate } from '$lib/server/errors';
import { getWidgetSummary } from '$lib/server/widgets/summary';

export const GET: RequestHandler = async ({ locals, url }) => {
	try {
		const userId = requireAuth(locals);
		const date = url.searchParams.get('date');
		return json(await getWidgetSummary(userId, date === null ? undefined : requireDate(date)));
	} catch (error) {
		return handleApiError(error);
	}
};
