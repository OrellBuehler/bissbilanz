import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAuth, validationError } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import { swissFoodService, swissLang, toSwissFoodProduct } from '$lib/server/swiss-foods';
import { swissFoodSearchQuerySchema } from '$lib/server/validation/swiss-foods';

// Below the Bun adapter's 10 s idle timeout: food records still loading then are left out.
const SEARCH_BUDGET_MS = 7000;

export const GET: RequestHandler = async ({ locals, url }) => {
	try {
		const userId = requireAuth(locals);
		rateLimit(`swiss-search:${userId}`, 30, 60_000);
		const parsed = swissFoodSearchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
		if (!parsed.success) return validationError(parsed.error);
		const { q, lang, limit } = parsed.data;
		const { foods, unavailable } = await swissFoodService.search(
			q,
			lang ?? swissLang(locals.user?.locale),
			{ userId, limit, budgetMs: SEARCH_BUDGET_MS }
		);
		return json({ results: foods.map(toSwissFoodProduct), unavailable });
	} catch (error) {
		return handleApiError(error);
	}
};
