import { browser } from '$app/env';
import { enqueue } from '$lib/stores/offline-queue';
import { watchRequest } from '$lib/stores/server-health';
import { IDEMPOTENCY_KEY_HEADER, CLIENT_EDITED_AT_HEADER } from '$lib/sync/contract';
import {
	applyClientVersionHeaders,
	isUpdateRequired,
	reloadForUpdate
} from '$lib/utils/client-version';

export const NO_QUEUE_HEADER = 'x-no-queue';

function withoutNoQueue(headers: Headers): Headers {
	headers.delete(NO_QUEUE_HEADER);
	return headers;
}

/**
 * Stamp idempotency + edit-time headers on online writes so they get the same
 * dedup + last-write-wins treatment as queued (offline) writes. Existing headers
 * are never overwritten — callers that already set their own key win.
 */
function applySyncHeaders(headers: Headers, isWrite: boolean): Headers {
	if (!isWrite) return headers;
	if (!headers.has(IDEMPOTENCY_KEY_HEADER)) {
		headers.set(IDEMPOTENCY_KEY_HEADER, crypto.randomUUID());
	}
	if (!headers.has(CLIENT_EDITED_AT_HEADER)) {
		headers.set(CLIENT_EDITED_AT_HEADER, new Date().toISOString());
	}
	return headers;
}

/**
 * A failed online write carries the headers it was sent with, so the offline
 * fallback can queue the replay under the SAME idempotency key. If the request
 * committed server-side before the connection dropped, the replay is then
 * recognised as a duplicate instead of creating a second row.
 */
export type SentWriteHeaders = { idempotencyKey?: string; clientEditedAt?: string };

/** Headers of each write's response, for a write the server answered with a retryable error. */
const answeredWrites = new WeakMap<Response, SentWriteHeaders>();

/** The headers a write was sent with, from its thrown error or its response. */
export function sentWriteHeaders(source: unknown): SentWriteHeaders {
	if (source instanceof Response) return answeredWrites.get(source) ?? {};
	const sent = (source as { sentWrite?: SentWriteHeaders } | null)?.sentWrite;
	return sent ?? {};
}

function sentWith(headers: Headers): SentWriteHeaders {
	return {
		idempotencyKey: headers.get(IDEMPOTENCY_KEY_HEADER) ?? undefined,
		clientEditedAt: headers.get(CLIENT_EDITED_AT_HEADER) ?? undefined
	};
}

function tagFailedWrite(err: unknown, headers: Headers): never {
	if (err && typeof err === 'object') {
		(err as { sentWrite?: SentWriteHeaders }).sentWrite = sentWith(headers);
	}
	throw err;
}

function tagAnsweredWrite(response: Response, headers: Headers, isWrite: boolean): Response {
	if (isWrite) answeredWrites.set(response, sentWith(headers));
	return response;
}

export async function apiFetch(input: Request | string, init?: RequestInit): Promise<Response> {
	const response =
		input instanceof Request ? await apiFetchRequest(input) : await apiFetchString(input, init);
	if (browser && isUpdateRequired(response)) await reloadForUpdate();
	return response;
}

async function apiFetchRequest(request: Request): Promise<Response> {
	const method = request.method.toUpperCase();
	const isWrite =
		method === 'POST' || method === 'PATCH' || method === 'DELETE' || method === 'PUT';

	if (browser && !navigator.onLine && isWrite) {
		const contentType = request.headers.get('content-type') ?? '';
		if (contentType.includes('multipart/form-data') || request.headers.has(NO_QUEUE_HEADER)) {
			throw new TypeError('Failed to fetch');
		}
		const bodyText = await request.clone().text();
		const body = bodyText ? JSON.parse(bodyText) : {};
		const meta = urlToMeta(request.url, body);
		await enqueue(method, request.url, body, meta);
		return new Response(JSON.stringify({ queued: true }), {
			status: 200,
			headers: { 'content-type': 'application/json', 'x-queued': 'true' }
		});
	}

	if (browser) {
		const headers = applySyncHeaders(
			applyClientVersionHeaders(withoutNoQueue(new Headers(request.headers))),
			isWrite
		);
		try {
			const response = await watchRequest(
				(signal) =>
					fetch(new Request(request, { headers }), { duplex: 'half', signal } as RequestInit),
				{
					signal: request.signal,
					patient: request.headers.get('content-type')?.includes('multipart/form-data')
				}
			);
			return tagAnsweredWrite(response, headers, isWrite);
		} catch (err) {
			if (isWrite) tagFailedWrite(err, headers);
			throw err;
		}
	}

	return fetch(request, { duplex: 'half' } as RequestInit);
}

async function apiFetchString(url: string, options: RequestInit = {}): Promise<Response> {
	const method = options.method?.toUpperCase() ?? 'GET';
	const isWrite =
		method === 'POST' || method === 'PATCH' || method === 'DELETE' || method === 'PUT';

	if (browser && !navigator.onLine && isWrite) {
		if (options.body instanceof FormData || new Headers(options.headers).has(NO_QUEUE_HEADER)) {
			throw new TypeError('Failed to fetch');
		}

		const body = typeof options.body === 'string' ? JSON.parse(options.body) : {};
		const meta = urlToMeta(url, body);
		await enqueue(method, url, body, meta);
		return new Response(JSON.stringify({ queued: true }), {
			status: 200,
			headers: { 'content-type': 'application/json', 'x-queued': 'true' }
		});
	}

	if (browser) {
		const headers = applySyncHeaders(
			applyClientVersionHeaders(withoutNoQueue(new Headers(options.headers))),
			isWrite
		);
		try {
			const response = await watchRequest((signal) => fetch(url, { ...options, headers, signal }), {
				signal: options.signal,
				patient: options.body instanceof FormData
			});
			return tagAnsweredWrite(response, headers, isWrite);
		} catch (err) {
			if (isWrite) tagFailedWrite(err, headers);
			throw err;
		}
	}

	return fetch(url, options);
}

export function isQueued(response: Response): boolean {
	return response.headers.get('x-queued') === 'true';
}

export function urlToMeta(
	url: string,
	body?: Record<string, unknown>
): { affectedTable?: string; affectedId?: string } | undefined {
	const parsed = new URL(url, 'http://localhost');
	const parts = parsed.pathname.split('/').filter(Boolean);
	if (parts.length < 2 || parts[0] !== 'api') return undefined;

	// A day's properties are addressed by their date: in the body of a PUT, the query of a DELETE.
	if (parts[1] === 'day-properties') {
		const date = typeof body?.date === 'string' ? body.date : parsed.searchParams.get('date');
		return { affectedTable: 'dayProperties', affectedId: date ?? undefined };
	}

	const tableMap: Record<string, string> = {
		foods: 'foods',
		entries: 'foodEntries',
		recipes: 'recipes',
		goals: 'userGoals',
		preferences: 'userPreferences',
		'meal-types': 'customMealTypes',
		supplements: 'supplements',
		weight: 'weightEntries',
		sleep: 'sleepEntries',
		reminders: 'reminders',
		fasts: 'fastingSessions',
		'meal-plan': 'plannedMeals'
	};

	// The shopping list's rows sit one level deeper; a remembered name or department goes by its key.
	if (parts[1] === 'shopping') {
		if (parts[2] === 'items') return { affectedTable: 'shoppingItems', affectedId: parts[3] };
		const key = typeof body?.key === 'string' ? body.key : undefined;
		return parts[2] === 'prefs' ? { affectedTable: 'shoppingPrefs', affectedId: key } : undefined;
	}

	const table = tableMap[parts[1]];
	if (!table) return undefined;

	const id = parts.length >= 3 ? parts[2] : undefined;
	return { affectedTable: table, affectedId: id };
}
