import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import {
	foodService,
	type SwissFoodProduct,
	type SwissLang
} from '$lib/services/food-service.svelte';
import {
	OFF_SEARCH_PAUSE_MS,
	askOff,
	offSearchTerm,
	type OffProduct
} from '$lib/services/off-search';
import type { DexieFood } from '$lib/db/types';

export type ExternalPick =
	{ kind: 'swiss'; product: SwissFoodProduct } | { kind: 'off'; product: OffProduct };

export type ExternalHits = {
	swiss: SwissFoodProduct[];
	off: OffProduct[];
	swissLoading: boolean;
	offLoading: boolean;
	offUnavailable: boolean;
};

export const NO_EXTERNAL_HITS: ExternalHits = {
	swiss: [],
	off: [],
	swissLoading: false,
	offLoading: false,
	offUnavailable: false
};

const MIN_QUERY_LENGTH = 2;
const SPARSE_BELOW = 5;
export const EXTERNAL_DEBOUNCE_MS = 300;

/**
 * What to ask the Swiss Food Composition Database and Open Food Facts for: the
 * query, once it has two letters or digits, and only while the user's own foods
 * matching it are few. Null when nothing external is wanted, which includes
 * offline, where the own foods are all there is.
 */
export const externalTerm = (query: string, ownCount: number, online: boolean): string | null => {
	const term = query.trim();
	return online && term.length >= MIN_QUERY_LENGTH && ownCount < SPARSE_BELOW ? term : null;
};

/** The Swiss hits worth a row: each food once, and none the user already has a food named like. */
export const offeredSwiss = (
	hits: SwissFoodProduct[],
	own: Pick<DexieFood, 'name'>[]
): SwissFoodProduct[] => {
	const owned = new Set(own.map((food) => food.name.toLowerCase()));
	const seen = new Set<string>();
	return hits.filter((hit) => {
		if (seen.has(hit.id) || owned.has(hit.name.toLowerCase())) return false;
		seen.add(hit.id);
		return true;
	});
};

export const pickKey = (pick: ExternalPick): string =>
	pick.kind === 'swiss' ? `swiss:${pick.product.id}` : `off:${pick.product.barcode}`;

const reportUnlessOffline = (err: unknown, context: string) => {
	if (!(browser && !navigator.onLine)) Sentry.captureException(err, { extra: { context } });
};

async function searchSwissHits(term: string, lang: SwissLang): Promise<SwissFoodProduct[]> {
	try {
		const { data } = await foodService.searchSwiss(term, lang);
		return data?.results ?? [];
	} catch (err) {
		reportUnlessOffline(err, 'ingredient-sources.swissSearch');
		return [];
	}
}

/**
 * Asks both sources for `term`, each answering on its own so the Swiss hits
 * never wait for Open Food Facts, which is asked later and not for two letters
 * (`offSearchTerm`). `onUpdate` gets the loading state at once and then every
 * answer; the returned function cancels the pending or running search, after
 * which `onUpdate` is not called again. A failed or unavailable source answers
 * with no hits; `offUnavailable` tells that apart from nothing found.
 */
export function startExternalSearch(
	term: string,
	lang: SwissLang,
	onUpdate: (hits: ExternalHits) => void
): () => void {
	let cancelled = false;
	const offTerm = offSearchTerm(term, true);
	let hits: ExternalHits = {
		...NO_EXTERNAL_HITS,
		swissLoading: true,
		offLoading: offTerm !== null
	};
	const update = (patch: Partial<ExternalHits>) => {
		if (cancelled) return;
		hits = { ...hits, ...patch };
		onUpdate(hits);
	};
	onUpdate(hits);
	const swissTimer = setTimeout(() => {
		void searchSwissHits(term, lang).then((swiss) => update({ swiss, swissLoading: false }));
	}, EXTERNAL_DEBOUNCE_MS);
	const offTimer =
		offTerm === null
			? undefined
			: setTimeout(() => {
					void askOff(offTerm, 'ingredient-sources.offSearch').then(({ results, unavailable }) =>
						update({ off: results, offLoading: false, offUnavailable: unavailable })
					);
				}, OFF_SEARCH_PAUSE_MS);
	return () => {
		cancelled = true;
		clearTimeout(swissTimer);
		clearTimeout(offTimer);
	};
}

/**
 * Copies the hit into the user's foods (Swiss: POST /api/swiss-foods/{id}/save,
 * Open Food Facts: by barcode) and returns the food, now also in the local
 * mirror. Null when the source could not hand it over: offline, rate limited,
 * unavailable, gone.
 */
export async function adoptPick(pick: ExternalPick, lang: SwissLang): Promise<DexieFood | null> {
	try {
		return pick.kind === 'swiss'
			? await foodService.saveFromSwiss(pick.product.id, lang)
			: await foodService.saveFromOFF(pick.product.barcode);
	} catch (err) {
		reportUnlessOffline(err, 'ingredient-sources.adopt');
		return null;
	}
}
