import * as Sentry from '@sentry/sveltekit';
import { json } from '@sveltejs/kit';
import type { User } from '$lib/server/schema';
import { validationError } from '$lib/server/errors';
import {
	swissFoodIdParamsSchema,
	swissFoodLangQuerySchema
} from '$lib/server/validation/swiss-foods';
import { SwissFoodDatabaseError, swissLang, type SwissLang } from './index';

const RETRY_AFTER_SECONDS = 60;

/** The food id and language of a `/api/swiss-foods/{id}` request, or the 400 to answer. */
export function swissFoodRequest(
	params: Record<string, string>,
	url: URL,
	user: User | undefined
): { foodId: number; lang: SwissLang } | Response {
	const id = swissFoodIdParamsSchema.safeParse(params);
	if (!id.success) return validationError(id.error);
	const query = swissFoodLangQuerySchema.safeParse(Object.fromEntries(url.searchParams));
	if (!query.success) return validationError(query.error);
	return { foodId: Number(id.data.id), lang: query.data.lang ?? swissLang(user?.locale) };
}

/** The database could not answer and nothing was cached: an expected outage, not a bug. */
export function swissUnavailableResponse(error: SwissFoodDatabaseError): Response {
	Sentry.addBreadcrumb({
		category: 'swiss-foods',
		level: 'warning',
		message: 'Swiss Food Composition Database lookup failed',
		data: { reason: error.reason }
	});
	const limited = error.reason === 'rate_limited';
	return json(
		{
			error: error.message,
			code: limited ? 'rate_limited' : 'swiss_unavailable'
		},
		{ status: limited ? 429 : 503, headers: { 'Retry-After': String(RETRY_AFTER_SECONDS) } }
	);
}
