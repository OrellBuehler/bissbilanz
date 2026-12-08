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
import { hasCoreNutrients, isSwissQuery, normalizeSwissQuery, rankSwissHits } from './mapping';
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
// not have: a new query costs one list call plus one per record not cached.
export const SWISS_USER_CALLS_PER_HOUR = 300;

export const swissLang = (value: string | null | undefined): SwissLang =>
	value?.trim().toLowerCase().startsWith('de') ? 'de' : 'en';

export const isSwissSourceName = (brand: string | null | undefined) =>
	!!brand && Object.values(SWISS_SOURCE_NAMES).includes(brand.trim());

export type SwissSearchOptions = {
	userId: string;
	limit?: number;
	/**
	 * How long to wait for what the cache does not have (the list, then the
	 * records); what arrives later is cached for the next lookup and left out.
	 */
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
	/** One food by its Swiss food id, cache first; null when the database has no such food or not its five core values. */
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
		rateLimit(`swiss-foods:${userId}`, SWISS_USER_CALLS_PER_HOUR, HOUR_MS);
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
	// DBIDs the API answered 404 for, with when: not asked again in this version.
	const missingDetails = new Map<number, number>();

	function checkVersion(): Promise<string | null> {
		versionCheck ??= (async () => {
			try {
				const next = await client.dbVersion();
				if (next !== version) missingDetails.clear();
				version = next;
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

	/** The version to judge the cache by, without waiting: a check that is due runs in the background. */
	function knownVersion(): string | null {
		if (now() >= nextVersionCheck) {
			checkVersion().catch((error: unknown) =>
				Sentry.captureException(error, { tags: { job: 'swiss-foods' } })
			);
		}
		return version;
	}

	/** For a lookup that asks the API anyway: the version after a due check, waited for until the deadline. */
	async function versionBy(deadline: number): Promise<string | null> {
		if (now() >= nextVersionCheck) await settleWithin(checkVersion(), deadline - now());
		return version;
	}

	const isFresh = (row: { fetchedAt: Date; dbVersion: string | null }, current: string | null) =>
		now() - row.fetchedAt.getTime() < SWISS_CACHE_TTL_MS &&
		(current === null || row.dbVersion === current);

	function isMissing(dbid: number) {
		const seen = missingDetails.get(dbid);
		if (seen === undefined) return false;
		if (now() - seen < SWISS_CACHE_TTL_MS) return true;
		missingDetails.delete(dbid);
		return false;
	}

	const deadlineIn = (budgetMs: number | undefined) =>
		budgetMs === undefined ? Infinity : now() + budgetMs;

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

	/** One record from the API; the caller joins a request already on its way for free. */
	function loadDetail(dbid: number, lang: SwissLang, current: string | null, userId: string) {
		const key = `${lang}:${dbid}`;
		let pending = details.get(key);
		if (!pending) {
			limitUser(userId);
			pending = (async () => {
				const record = await client.foodDetail(dbid, lang);
				if (!record) {
					missingDetails.set(dbid, now());
					return null;
				}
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

	async function findHits(
		query: string,
		lang: SwissLang,
		userId: string,
		deadline: number
	): Promise<SwissHitsResult> {
		const normalized = normalizeSwissQuery(query);
		if (!isSwissQuery(normalized, SWISS_MIN_QUERY_LENGTH)) return { hits: [], unavailable: false };
		const cached = await store.getSearch(normalized, lang);
		if (cached && isFresh(cached, knownVersion())) {
			return { hits: cached.results, unavailable: false };
		}
		try {
			const current = await versionBy(deadline);
			const refresh = refreshSearch(normalized, lang, userId, current);
			if (await settleWithin(refresh, deadline - now())) {
				return { hits: await refresh, unavailable: false };
			}
			Sentry.addBreadcrumb({
				category: 'swiss-foods',
				level: 'info',
				message: 'Swiss food search still loading when the search answered'
			});
		} catch (error) {
			if (!isSwissFailure(error)) throw error;
		}
		// A failed or late refresh keeps serving what the cache has.
		return cached ? { hits: cached.results, unavailable: false } : { hits: [], unavailable: true };
	}

	async function loadRecords(
		wanted: SwissSearchHit[],
		lang: SwissLang,
		userId: string,
		deadline: number
	): Promise<SwissSearchResult> {
		if (wanted.length === 0) return { foods: [], unavailable: false };
		const known = knownVersion();
		const rows = await store.getFoods(wanted.map((hit) => hit.foodId));
		const found = new Map<number, StoredSwissFood>();
		const stale = new Map<number, StoredSwissFood>();
		const gone = new Set<number>();
		const missing: SwissSearchHit[] = [];
		for (const hit of wanted) {
			const own = rows.find((row) => row.foodId === hit.foodId && row.lang === lang);
			if (own && own.dbid === hit.dbid && isFresh(own, known)) {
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
					isFresh(row, known)
			);
			if (other) {
				const copy = { ...other, lang, name: hit.name, category: hit.category };
				await store.putFood(copy);
				found.set(hit.foodId, copy);
				continue;
			}
			if (isMissing(hit.dbid)) {
				gone.add(hit.foodId);
				continue;
			}
			if (own) stale.set(hit.foodId, own);
			missing.push(hit);
		}
		if (missing.length === 0) return { foods: inOrder(wanted, found), unavailable: false };

		let failed = false;
		const current = await versionBy(deadline);
		const queue = [...missing];
		const worker = async () => {
			while (queue.length > 0 && now() < deadline) {
				const hit = queue.shift()!;
				try {
					const row = await loadDetail(hit.dbid, lang, current, userId);
					if (row) found.set(hit.foodId, row);
					else gone.add(hit.foodId);
				} catch (error) {
					if (!isSwissFailure(error)) throw error;
					failed = true;
					// Over the user's budget, every further record would be refused too.
					if (error.reason === 'rate_limited') queue.length = 0;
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
		return { foods: inOrder(wanted, found), unavailable };
	}

	async function loadFood(
		foodId: number,
		lang: SwissLang,
		userId: string
	): Promise<StoredSwissFood | null> {
		const rows = await store.getFoods([foodId]);
		const own = rows.find((row) => row.lang === lang);
		if (own && isFresh(own, knownVersion())) return own;
		try {
			const current = await versionBy(Infinity);
			// A DBID belongs to one database version; ask for the current one
			// unless a record of this version is cached.
			let dbid = rows.find((row) => current === null || row.dbVersion === current)?.dbid ?? null;
			if (dbid === null) {
				limitUser(userId);
				dbid = await client.dbidForFood(foodId);
			}
			if (dbid === null || isMissing(dbid)) return null;
			const row = await loadDetail(dbid, lang, current, userId);
			return row && row.foodId === foodId ? row : null;
		} catch (error) {
			if (!isSwissFailure(error)) throw error;
			// The requested language first; else the other one, which says so in its `lang`.
			const fallback = own ?? rows.find((row) => row.lang !== lang);
			if (fallback) return fallback;
			throw error;
		}
	}

	return {
		hits: (query, lang, { userId, budgetMs }) =>
			findHits(query, lang, userId, deadlineIn(budgetMs)),
		records: (wanted, lang, { userId, budgetMs }) =>
			loadRecords(wanted, lang, userId, deadlineIn(budgetMs)),
		async search(query, lang, { userId, limit, budgetMs }) {
			// One budget for the whole search: the list, then the records.
			const deadline = deadlineIn(budgetMs);
			const result = await findHits(query, lang, userId, deadline);
			const wanted = result.hits.slice(0, Math.min(Math.max(limit ?? 10, 1), SWISS_MAX_RESULTS));
			const loaded = await loadRecords(wanted, lang, userId, deadline);
			return {
				foods: loaded.foods.filter((food) => hasCoreNutrients(food.nutrients)),
				unavailable: result.unavailable || loaded.unavailable
			};
		},
		async get(foodId, lang, { userId }) {
			const food = await loadFood(foodId, lang, userId);
			// Like a search, a record without the five core values is no food to offer.
			return food && hasCoreNutrients(food.nutrients) ? food : null;
		}
	};
}

const inOrder = (wanted: SwissSearchHit[], found: Map<number, StoredSwissFood>) =>
	wanted.flatMap((hit) => {
		const food = found.get(hit.foodId);
		return food ? [food] : [];
	});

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
			// An outage already left its breadcrumb; anything else is a bug.
			if (error && !isSwissFailure(error)) {
				Sentry.captureException(error, { tags: { job: 'swiss-foods' } });
			}
		});
		return false;
	}
	if (first.error) throw first.error;
	return true;
}

export const swissFoodService = createSwissFoodService();

/** Drops cached searches past their 30 days: what people typed is not kept longer. */
export const cleanupSwissFoodSearches = (store: SwissFoodStore = postgresSwissFoodStore) =>
	store.purgeSearches(new Date(Date.now() - SWISS_CACHE_TTL_MS));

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
