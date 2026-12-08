import * as Sentry from '@sentry/sveltekit';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { RateLimitError, noteRateLimited } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import type { SwissSearchHit } from '$lib/server/schema';
import {
	SwissFoodDatabaseError,
	createSwissFoodClient,
	type SwissFoodClient,
	type SwissLang
} from './client';
import { hasCoreNutrients, normalizeSwissQuery, rankSwissHits } from './mapping';
import { postgresSwissFoodStore, type StoredSwissFood, type SwissFoodStore } from './store';

export { SwissFoodDatabaseError, type SwissLang } from './client';
export type { StoredSwissFood } from './store';

export const SWISS_SOURCE_URL = 'https://naehrwertdaten.ch';
/** The attribution the licence asks for, in the app's languages. */
export const SWISS_SOURCE_NAMES: Record<SwissLang, string> = {
	en: 'Swiss Food Composition Database, FSVO',
	de: 'Schweizer Nährwertdatenbank, BLV'
};

export const SWISS_MIN_QUERY_LENGTH = 2;
export const SWISS_MAX_RESULTS = 20;
export const SWISS_CACHE_TTL_MS = 30 * 24 * 60 * 60_000;
const VERSION_CHECK_MS = 24 * 60 * 60_000;
const VERSION_RETRY_MS = 60 * 60_000;
const DETAIL_CONCURRENCY = 2;
const HOUR_MS = 60 * 60_000;
// API calls one user can cause per hour by asking for something the cache does
// not have: a new query, or a food nobody looked at in this language.
const USER_LOOKUPS_PER_HOUR = 60;

export const swissLang = (value: string | null | undefined): SwissLang =>
	value?.trim().toLowerCase().startsWith('de') ? 'de' : 'en';

export const isSwissSourceName = (brand: string | null | undefined) =>
	!!brand && Object.values(SWISS_SOURCE_NAMES).includes(brand.trim());

export type SwissSearchOptions = {
	userId: string;
	limit?: number;
	/** How long to wait for food records the cache does not have yet; the rest are left out. */
	budgetMs?: number;
};

export type SwissSearchResult = { foods: StoredSwissFood[]; unavailable: boolean };
export type SwissHitsResult = { hits: SwissSearchHit[]; unavailable: boolean };

export type SwissFoodService = {
	/** Ranked matches of a query with their full records, cache first. */
	search(query: string, lang: SwissLang, options: SwissSearchOptions): Promise<SwissSearchResult>;
	/** Ranked matches of a query by name only, cache first; records are loaded with `records`. */
	hits(query: string, lang: SwissLang, options: SwissSearchOptions): Promise<SwissHitsResult>;
	/** The records of these matches, cache first; a record that cannot be loaded is left out. */
	records(
		hits: SwissSearchHit[],
		lang: SwissLang,
		options: SwissSearchOptions
	): Promise<SwissSearchResult>;
	/** One food by its Swiss food id, cache first; null when the database has no such food. */
	get(
		foodId: number,
		lang: SwissLang,
		options: { userId: string }
	): Promise<StoredSwissFood | null>;
};

type ServiceOptions = {
	client?: SwissFoodClient;
	store?: SwissFoodStore;
	now?: () => number;
};

function limitUser(userId: string) {
	try {
		rateLimit(`swiss-foods:${userId}`, USER_LOOKUPS_PER_HOUR, HOUR_MS);
	} catch (error) {
		if (!(error instanceof RateLimitError)) throw error;
		noteRateLimited(error);
		throw new SwissFoodDatabaseError('rate_limited');
	}
}

const isSwissFailure = (error: unknown): error is SwissFoodDatabaseError =>
	error instanceof SwissFoodDatabaseError;

export function createSwissFoodService(options: ServiceOptions = {}): SwissFoodService {
	const client = options.client ?? createSwissFoodClient();
	const store = options.store ?? postgresSwissFoodStore;
	const now = options.now ?? Date.now;

	let version: string | null = null;
	let nextVersionCheck = 0;
	let versionCheck: Promise<string | null> | null = null;
	const searches = new Map<string, Promise<SwissSearchHit[]>>();
	const details = new Map<string, Promise<StoredSwissFood | null>>();

	function currentVersion(): Promise<string | null> {
		if (now() < nextVersionCheck) return Promise.resolve(version);
		versionCheck ??= (async () => {
			try {
				version = await client.dbVersion();
				nextVersionCheck = now() + VERSION_CHECK_MS;
			} catch (error) {
				if (!isSwissFailure(error)) throw error;
				nextVersionCheck = now() + VERSION_RETRY_MS;
			}
			return version;
		})().finally(() => {
			versionCheck = null;
		});
		return versionCheck;
	}

	const isFresh = (row: { fetchedAt: Date; dbVersion: string | null }, current: string | null) =>
		now() - row.fetchedAt.getTime() < SWISS_CACHE_TTL_MS &&
		(current === null || row.dbVersion === current);

	function refreshSearch(query: string, lang: SwissLang, userId: string, current: string | null) {
		const key = `${lang}:${query}`;
		let pending = searches.get(key);
		if (!pending) {
			pending = (async () => {
				limitUser(userId);
				const hits = rankSwissHits(query, await client.listFoods(query, lang)).slice(
					0,
					SWISS_MAX_RESULTS
				);
				await store.putSearch({
					query,
					lang,
					results: hits,
					dbVersion: current,
					fetchedAt: new Date(now())
				});
				return hits;
			})().finally(() => searches.delete(key));
			searches.set(key, pending);
		}
		return pending;
	}

	function loadDetail(dbid: number, lang: SwissLang, current: string | null) {
		const key = `${lang}:${dbid}`;
		let pending = details.get(key);
		if (!pending) {
			pending = (async () => {
				const record = await client.foodDetail(dbid, lang);
				if (!record) return null;
				const row: StoredSwissFood = {
					...record,
					lang,
					dbVersion: current,
					fetchedAt: new Date(now())
				};
				await store.putFood(row);
				return row;
			})().finally(() => details.delete(key));
			details.set(key, pending);
		}
		return pending;
	}

	async function hits(
		query: string,
		lang: SwissLang,
		{ userId }: SwissSearchOptions
	): Promise<SwissHitsResult> {
		const normalized = normalizeSwissQuery(query);
		if (normalized.length < SWISS_MIN_QUERY_LENGTH) return { hits: [], unavailable: false };
		const current = await currentVersion();
		const cached = await store.getSearch(normalized, lang);
		if (cached && isFresh(cached, current)) return { hits: cached.results, unavailable: false };
		try {
			return { hits: await refreshSearch(normalized, lang, userId, current), unavailable: false };
		} catch (error) {
			if (!isSwissFailure(error)) throw error;
			// A failed refresh keeps serving what the cache has.
			return cached
				? { hits: cached.results, unavailable: false }
				: { hits: [], unavailable: true };
		}
	}

	async function records(
		wanted: SwissSearchHit[],
		lang: SwissLang,
		{ budgetMs }: SwissSearchOptions
	): Promise<SwissSearchResult> {
		if (wanted.length === 0) return { foods: [], unavailable: false };
		const current = await currentVersion();
		const rows = await store.getFoods(wanted.map((hit) => hit.foodId));
		const found = new Map<number, StoredSwissFood>();
		const stale = new Map<number, StoredSwissFood>();
		const missing: SwissSearchHit[] = [];
		for (const hit of wanted) {
			const own = rows.find((row) => row.foodId === hit.foodId && row.lang === lang);
			if (own && own.dbid === hit.dbid && isFresh(own, current)) {
				found.set(hit.foodId, own);
				continue;
			}
			// The values do not depend on the language: a record cached in the
			// other language only needs this language's name, which the match has.
			const other = rows.find(
				(row) =>
					row.foodId === hit.foodId &&
					row.lang !== lang &&
					row.dbid === hit.dbid &&
					isFresh(row, current)
			);
			if (other) {
				const copy = { ...other, lang, name: hit.name, category: hit.category };
				await store.putFood(copy);
				found.set(hit.foodId, copy);
				continue;
			}
			if (own) stale.set(hit.foodId, own);
			missing.push(hit);
		}

		let failed = false;
		const gone = new Set<number>();
		const deadline = budgetMs === undefined ? Infinity : now() + budgetMs;
		const queue = [...missing];
		const worker = async () => {
			while (queue.length > 0 && now() < deadline) {
				const hit = queue.shift()!;
				try {
					const row = await loadDetail(hit.dbid, lang, current);
					if (row) found.set(hit.foodId, row);
					else gone.add(hit.foodId);
				} catch (error) {
					if (!isSwissFailure(error)) throw error;
					failed = true;
				}
			}
		};
		const done = await settleWithin(
			Promise.all(Array.from({ length: Math.min(DETAIL_CONCURRENCY, missing.length) }, worker)),
			deadline - now()
		);
		if (!done) {
			Sentry.addBreadcrumb({
				category: 'swiss-foods',
				level: 'info',
				message: 'Swiss food records still loading when the search answered',
				data: { waiting: missing.filter((hit) => !found.has(hit.foodId)).length }
			});
		}
		// A record the API could not send in time is served from the stale cache.
		for (const hit of missing) {
			const old = stale.get(hit.foodId);
			if (!found.has(hit.foodId) && old && !gone.has(hit.foodId)) found.set(hit.foodId, old);
		}
		const unavailable =
			failed || !done || missing.some((hit) => !found.has(hit.foodId) && !gone.has(hit.foodId));
		return {
			foods: wanted.flatMap((hit) => {
				const food = found.get(hit.foodId);
				return food ? [food] : [];
			}),
			unavailable
		};
	}

	return {
		hits,
		records,
		async search(query, lang, options) {
			const result = await hits(query, lang, options);
			const limit = Math.min(Math.max(options.limit ?? 10, 1), SWISS_MAX_RESULTS);
			const loaded = await records(result.hits.slice(0, limit), lang, options);
			return {
				foods: loaded.foods.filter((food) => hasCoreNutrients(food.nutrients)),
				unavailable: result.unavailable || loaded.unavailable
			};
		},
		async get(foodId, lang, { userId }) {
			const current = await currentVersion();
			const rows = await store.getFoods([foodId]);
			const own = rows.find((row) => row.lang === lang);
			if (own && isFresh(own, current)) return own;
			try {
				limitUser(userId);
				// A DBID belongs to one database version; ask for the current one
				// unless a record of this version is cached.
				const known = rows.find((row) => current === null || row.dbVersion === current);
				const dbid = known?.dbid ?? (await client.dbidForFood(foodId));
				if (dbid === null) return null;
				const row = await loadDetail(dbid, lang, current);
				return row && row.foodId === foodId ? row : null;
			} catch (error) {
				if (!isSwissFailure(error)) throw error;
				const fallback = own ?? rows[0];
				if (fallback) return fallback;
				throw error;
			}
		}
	};
}

/**
 * Waits for the work at most `ms`; true when it finished in time. Work still
 * running goes on in the background (what it loads is cached), and an error it
 * throws later is reported instead of left unhandled.
 */
async function settleWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
	if (!Number.isFinite(ms)) {
		await work;
		return true;
	}
	const settled = work.then(
		() => ({ error: null }),
		(error: unknown) => ({ error: error ?? new Error('Swiss food records failed') })
	);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), Math.max(ms, 0));
	});
	const first = await Promise.race([settled, timeout]);
	clearTimeout(timer);
	if (first === null) {
		void settled.then(({ error }) => {
			if (error) Sentry.captureException(error, { tags: { job: 'swiss-foods' } });
		});
		return false;
	}
	if (first.error) throw first.error;
	return true;
}

export const swissFoodService = createSwissFoodService();

/** A food of the Swiss database as the API returns it: per 100 g, adoptable like an Open Food Facts product. */
export function toSwissFoodProduct(food: StoredSwissFood) {
	const lang = swissLang(food.lang);
	const value = (key: string) => {
		const amount = food.nutrients[key];
		return typeof amount === 'number' ? amount : null;
	};
	return {
		id: String(food.foodId),
		name: food.name,
		brand: SWISS_SOURCE_NAMES[lang],
		category: food.category,
		generic: food.generic,
		language: lang,
		servingSize: 100,
		servingUnit: 'g' as const,
		calories: value('calories') ?? 0,
		protein: value('protein') ?? 0,
		carbs: value('carbs') ?? 0,
		fat: value('fat') ?? 0,
		fiber: value('fiber') ?? 0,
		...Object.fromEntries(ALL_NUTRIENT_KEYS.map((key) => [key, value(key)])),
		sourceName: SWISS_SOURCE_NAMES[lang],
		sourceUrl: SWISS_SOURCE_URL
	};
}

export type SwissFoodProduct = ReturnType<typeof toSwissFoodProduct>;
