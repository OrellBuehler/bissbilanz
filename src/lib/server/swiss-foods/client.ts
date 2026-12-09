import * as Sentry from '@sentry/sveltekit';
import { z } from 'zod';
import { config } from '$lib/server/env';
import { RateLimitError, noteRateLimited } from '$lib/server/errors';
import { parseRetryAfter } from '$lib/server/openfoodfacts';
import { rateLimit } from '$lib/server/rate-limit';
import type { SwissSearchHit } from '$lib/server/schema';
import {
	mapSwissDetail,
	swissDetailSchema,
	swissListRowSchema,
	swissListSchema,
	toSearchHits,
	type SwissFoodRecord
} from './mapping';

export const SWISS_API_BASE =
	'https://api.webapp.prod.blv.foodcase-services.com/BLV_WebApp_WS/webresources/BLV-api';
const USER_AGENT = 'Bissbilanz/1.0 (https://github.com/OrellBuehler/bissbilanz)';
const REQUEST_TIMEOUT_MS = 10_000;
// The API sorts matches by name; the full list of a short query stays a few
// hundred small rows, which the caller ranks itself.
const LIST_LIMIT = 1000;
const HOUR_MS = 60 * 60_000;
// Every request this server sends, whoever caused it.
const GLOBAL_REQUESTS_PER_HOUR = 2000;
// After a 429, a 5xx, a 403, no answer or one it cannot read (not JSON, another
// shape, a search that is gone), nothing is sent until the cooldown is over; it
// doubles with every failure in a row. Switched off, the client stays in it.
const BASE_COOLDOWN_MS = 15_000;
const MAX_COOLDOWN_MS = 15 * 60_000;

export type SwissFailure = 'unavailable' | 'rate_limited';

export class SwissFoodDatabaseError extends Error {
	constructor(
		readonly reason: SwissFailure,
		message = reason === 'rate_limited'
			? 'Too many Swiss Food Composition Database lookups for now. Use another source.'
			: 'The Swiss Food Composition Database is unavailable right now. Use another source.'
	) {
		super(message);
		this.name = 'SwissFoodDatabaseError';
	}
}

export type SwissLang = 'de' | 'en';

export type SwissFoodClient = {
	/** Every food whose name or a synonym contains the query, in the API's (alphabetical) order. */
	listFoods(query: string, lang: SwissLang, signal?: AbortSignal): Promise<SwissSearchHit[]>;
	/** The full record of one food; null when the API has no record with this DBID. */
	foodDetail(dbid: number, lang: SwissLang, signal?: AbortSignal): Promise<SwissFoodRecord | null>;
	/** The current database version, for example "V 7.1". */
	dbVersion(signal?: AbortSignal): Promise<string>;
	/** The DBID of the current record of a food; null when the API does not know the food. */
	dbidForFood(foodId: number, signal?: AbortSignal): Promise<number | null>;
};

type ClientOptions = { fetch?: typeof fetch; now?: () => number; enabled?: boolean };

const versionSchema = z.object({ versiontext: z.string().min(1) });
const dbidSchema = z.union([z.number().int(), z.array(z.number().int()).min(1)]);

export function createSwissFoodClient(options: ClientOptions = {}): SwissFoodClient {
	const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
	const now = options.now ?? Date.now;
	const enabled = () => options.enabled ?? config.swissFoods.enabled;
	let blockedUntil = 0;
	let failures = 0;
	const reported = new Set<string>();

	function coolDown(retryAfterSeconds: number | null) {
		failures++;
		const backoff = Math.min(BASE_COOLDOWN_MS * 2 ** (failures - 1), MAX_COOLDOWN_MS);
		const requested = retryAfterSeconds === null ? 0 : retryAfterSeconds * 1000;
		blockedUntil = Math.max(blockedUntil, now() + Math.max(backoff, requested));
	}

	const answered = <T>(value: T): T => {
		failures = 0;
		return value;
	};

	function reportOnce(signature: string, report: () => void) {
		if (reported.has(signature)) return;
		reported.add(signature);
		report();
	}

	async function request(path: string, signal?: AbortSignal): Promise<unknown> {
		if (!enabled() || now() < blockedUntil) throw new SwissFoodDatabaseError('unavailable');
		try {
			rateLimit('swiss-food-api', GLOBAL_REQUESTS_PER_HOUR, HOUR_MS);
		} catch (error) {
			if (!(error instanceof RateLimitError)) throw error;
			noteRateLimited(error);
			throw new SwissFoodDatabaseError('rate_limited');
		}

		const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
		let response: Response;
		try {
			response = await doFetch(`${SWISS_API_BASE}${path}`, {
				headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout
			});
		} catch (error) {
			if (signal?.aborted) throw error;
			coolDown(null);
			Sentry.addBreadcrumb({
				category: 'swiss-foods',
				level: 'warning',
				message: 'Swiss Food Composition Database did not answer',
				data: { path, reason: error instanceof Error ? error.name : 'unknown' }
			});
			throw new SwissFoodDatabaseError('unavailable');
		}

		if (response.status === 404) return null;
		if (!response.ok) {
			const throttled = response.status === 429 || response.status >= 500;
			if (throttled || response.status === 403) {
				coolDown(parseRetryAfter(response.headers.get('retry-after')));
			}
			if (throttled) {
				Sentry.addBreadcrumb({
					category: 'swiss-foods',
					level: 'warning',
					message: 'Swiss Food Composition Database refused a request',
					data: { path, status: response.status }
				});
			} else {
				reportOnce(`status:${response.status}`, () =>
					Sentry.captureException(
						new Error(`Swiss Food Composition Database answered ${response.status}`),
						{ tags: { job: 'swiss-foods' }, extra: { path } }
					)
				);
			}
			throw new SwissFoodDatabaseError('unavailable');
		}

		try {
			return await response.json();
		} catch (error) {
			if (signal?.aborted) throw error;
			coolDown(null);
			reportOnce('json', () =>
				Sentry.captureException(error, { tags: { job: 'swiss-foods' }, extra: { path } })
			);
			throw new SwissFoodDatabaseError('unavailable');
		}
	}

	const describeIssues = (error: z.ZodError) =>
		error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.code}`);

	function drift(path: string, issues: string[]): never {
		coolDown(null);
		reportOnce(`drift:${path.split('?')[0]?.replace(/\d+/g, ':id')}:${issues.join('|')}`, () =>
			Sentry.captureMessage('Swiss Food Composition Database answered in an unexpected shape', {
				level: 'warning',
				tags: { job: 'swiss-foods' },
				extra: { path, issues }
			})
		);
		throw new SwissFoodDatabaseError('unavailable');
	}

	function parse<T>(schema: z.ZodType<T>, body: unknown, path: string): T {
		const parsed = schema.safeParse(body);
		if (parsed.success) return parsed.data;
		return drift(path, describeIssues(parsed.error));
	}

	/** The rows that can be read; a few unreadable ones are dropped, a list of only those is drift. */
	function listRows(body: unknown, path: string) {
		const rows = parse(swissListSchema, body, path).map((row) => swissListRowSchema.safeParse(row));
		const valid = rows.flatMap((row) => (row.success ? [row.data] : []));
		const bad = rows.flatMap((row) => (row.success ? [] : describeIssues(row.error)));
		if (bad.length === 0) return valid;
		const issues = [...new Set(bad)].slice(0, 5);
		if (valid.length === 0) return drift(path, issues);
		Sentry.addBreadcrumb({
			category: 'swiss-foods',
			level: 'warning',
			message: 'Swiss Food Composition Database list rows dropped',
			data: { path, dropped: rows.length - valid.length, issues }
		});
		return valid;
	}

	return {
		async listFoods(query, lang, signal) {
			const params = new URLSearchParams({ search: query, lang, limit: String(LIST_LIMIT) });
			const path = `/foods?${params}`;
			const body = await request(path, signal);
			// No match is an empty list; a 404 means the search itself is gone.
			if (body === null) {
				coolDown(null);
				reportOnce('status:404:/foods', () =>
					Sentry.captureException(
						new Error('Swiss Food Composition Database answered 404 to a search'),
						{ tags: { job: 'swiss-foods' }, extra: { path } }
					)
				);
				throw new SwissFoodDatabaseError('unavailable');
			}
			return answered(toSearchHits(listRows(body, path)));
		},
		async foodDetail(dbid, lang, signal) {
			const path = `/food/${dbid}?lang=${lang}`;
			const body = await request(path, signal);
			return answered(body === null ? null : mapSwissDetail(parse(swissDetailSchema, body, path)));
		},
		async dbVersion(signal) {
			const path = '/versiondb';
			const body = await request(path, signal);
			if (body === null) throw new SwissFoodDatabaseError('unavailable');
			return answered(parse(versionSchema, body, path).versiontext.trim());
		},
		async dbidForFood(foodId, signal) {
			const path = `/fooddbid/${foodId}`;
			const body = await request(path, signal);
			if (body === null) return answered(null);
			const dbid = parse(dbidSchema, body, path);
			return answered(Array.isArray(dbid) ? dbid[0]! : dbid);
		}
	};
}
