import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import type { components } from '$lib/api/generated/schema';
import { foodService } from './food-service.svelte';

export type OffProduct = components['schemas']['OpenFoodFactsProduct'];

/** `unavailable`: Open Food Facts gave no answer, so no results does not mean that nothing matches. */
export type OffAnswer = { results: OffProduct[]; unavailable: boolean };

export const NO_OFF_ANSWER: OffAnswer = { results: [], unavailable: false };

/**
 * How long typing has to rest before Open Food Facts is asked: it allows ten
 * text searches a minute per address and forbids search-as-you-type.
 */
export const OFF_SEARCH_PAUSE_MS = 1000;
const OFF_MIN_QUERY_LENGTH = 3;

/** The term to ask Open Food Facts for, or null when it is not worth one of the few searches. */
export const offSearchTerm = (query: string, online: boolean): string | null => {
	const term = query.trim();
	return online && term.length >= OFF_MIN_QUERY_LENGTH ? term : null;
};

/** Never throws: a refusal, an outage or a lost connection is an `unavailable` answer. */
export async function askOff(term: string, context: string): Promise<OffAnswer> {
	try {
		const { data } = await foodService.searchOff(term);
		if (!data) return { results: [], unavailable: true };
		return {
			results: data.results,
			unavailable: data.unavailable === true && data.results.length === 0
		};
	} catch (err) {
		if (!(browser && !navigator.onLine)) Sentry.captureException(err, { extra: { context } });
		return { results: [], unavailable: true };
	}
}
