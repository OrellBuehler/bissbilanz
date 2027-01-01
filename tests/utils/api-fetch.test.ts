import 'fake-indexeddb/auto';
import { describe, expect, test, beforeEach, vi } from 'vitest';

// ── urlToMeta (pure function, no mocking needed) ──────────────────────────

import { urlToMeta, isQueued } from '../../src/lib/utils/api';

describe('urlToMeta', () => {
	test('names the meal plan and shopping tables', () => {
		expect(urlToMeta('/api/meal-plan/m1')).toEqual({
			affectedTable: 'plannedMeals',
			affectedId: 'm1'
		});
		expect(urlToMeta('/api/shopping/items/i1')).toEqual({
			affectedTable: 'shoppingItems',
			affectedId: 'i1'
		});
		expect(urlToMeta('/api/shopping/prefs', { key: 'name:reis' })).toEqual({
			affectedTable: 'shoppingPrefs',
			affectedId: 'name:reis'
		});
		expect(urlToMeta('/api/shopping')).toBeUndefined();
	});

	test('maps /api/foods to foods table', () => {
		expect(urlToMeta('/api/foods')).toEqual({ affectedTable: 'foods', affectedId: undefined });
	});

	test('maps /api/foods/:id to foods table with id', () => {
		expect(urlToMeta('/api/foods/abc-123')).toEqual({
			affectedTable: 'foods',
			affectedId: 'abc-123'
		});
	});

	test('maps /api/entries to foodEntries table', () => {
		expect(urlToMeta('/api/entries')).toEqual({
			affectedTable: 'foodEntries',
			affectedId: undefined
		});
	});

	test('maps /api/entries/:id to foodEntries table with id', () => {
		expect(urlToMeta('/api/entries/e1')).toEqual({
			affectedTable: 'foodEntries',
			affectedId: 'e1'
		});
	});

	test('maps /api/recipes to recipes table', () => {
		expect(urlToMeta('/api/recipes')).toEqual({
			affectedTable: 'recipes',
			affectedId: undefined
		});
	});

	test('maps /api/goals to userGoals table', () => {
		expect(urlToMeta('/api/goals')).toEqual({
			affectedTable: 'userGoals',
			affectedId: undefined
		});
	});

	test('maps /api/preferences to userPreferences table', () => {
		expect(urlToMeta('/api/preferences')).toEqual({
			affectedTable: 'userPreferences',
			affectedId: undefined
		});
	});

	test('maps /api/meal-types to customMealTypes table', () => {
		expect(urlToMeta('/api/meal-types')).toEqual({
			affectedTable: 'customMealTypes',
			affectedId: undefined
		});
	});

	test('maps /api/supplements to supplements table', () => {
		expect(urlToMeta('/api/supplements')).toEqual({
			affectedTable: 'supplements',
			affectedId: undefined
		});
	});

	test('maps /api/weight to weightEntries table', () => {
		expect(urlToMeta('/api/weight')).toEqual({
			affectedTable: 'weightEntries',
			affectedId: undefined
		});
	});

	test('maps /api/weight/:id to weightEntries table with id', () => {
		expect(urlToMeta('/api/weight/w1')).toEqual({
			affectedTable: 'weightEntries',
			affectedId: 'w1'
		});
	});

	test('returns undefined for unknown API routes', () => {
		expect(urlToMeta('/api/unknown')).toBeUndefined();
	});

	test('returns undefined for non-API paths', () => {
		expect(urlToMeta('/foods')).toBeUndefined();
	});

	test('returns undefined for root API path', () => {
		expect(urlToMeta('/api')).toBeUndefined();
	});

	test('handles full URLs with origin', () => {
		expect(urlToMeta('http://localhost:5173/api/foods/abc')).toEqual({
			affectedTable: 'foods',
			affectedId: 'abc'
		});
	});

	test('handles URLs with query parameters', () => {
		expect(urlToMeta('/api/foods?search=oats')).toEqual({
			affectedTable: 'foods',
			affectedId: undefined
		});
	});

	test('maps reminders and fasts to their tables', () => {
		expect(urlToMeta('/api/reminders/r1')).toEqual({
			affectedTable: 'reminders',
			affectedId: 'r1'
		});
		expect(urlToMeta('/api/fasts/s1')).toEqual({
			affectedTable: 'fastingSessions',
			affectedId: 's1'
		});
	});

	test("addresses a day's properties by the date in the body or the query", () => {
		expect(urlToMeta('/api/day-properties', { date: '2026-03-02', waterMl: 500 })).toEqual({
			affectedTable: 'dayProperties',
			affectedId: '2026-03-02'
		});
		expect(urlToMeta('/api/day-properties?date=2026-03-03')).toEqual({
			affectedTable: 'dayProperties',
			affectedId: '2026-03-03'
		});
		expect(urlToMeta('/api/day-properties', { date: 20260302 })).toEqual({
			affectedTable: 'dayProperties',
			affectedId: undefined
		});
	});
});

// ── isQueued helper ─────────────────────────────────────────────────────

describe('isQueued', () => {
	test('returns true when x-queued header is true', () => {
		const response = new Response('{}', {
			headers: { 'x-queued': 'true' }
		});
		expect(isQueued(response)).toBe(true);
	});

	test('returns false when x-queued header is absent', () => {
		const response = new Response('{}');
		expect(isQueued(response)).toBe(false);
	});

	test('returns false when x-queued header has other value', () => {
		const response = new Response('{}', {
			headers: { 'x-queued': 'false' }
		});
		expect(isQueued(response)).toBe(false);
	});
});

// ── apiFetch integration tests ───────────────────────────────────────────

vi.mock('$lib/stores/offline-queue', () => ({
	isServerDownStatus: (status: number) => status === 502 || status === 503 || status === 504,
	enqueue: vi.fn().mockResolvedValue(undefined)
}));

import { apiFetch, sentWriteHeaders, NO_QUEUE_HEADER } from '../../src/lib/utils/api';
import { enqueue } from '$lib/stores/offline-queue';

describe('apiFetch', () => {
	let onLineValue = true;

	if (typeof globalThis.navigator === 'undefined') {
		Object.defineProperty(globalThis, 'navigator', {
			value: {},
			writable: true,
			configurable: true
		});
	}

	function setOnline(value: boolean) {
		onLineValue = value;
		Object.defineProperty(globalThis.navigator, 'onLine', {
			get: () => onLineValue,
			configurable: true
		});
	}

	beforeEach(() => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		setOnline(true);
	});

	// ── Offline write tests ──────────────────────────────────────────────

	describe('offline writes', () => {
		test('queues POST request when offline', async () => {
			setOnline(false);

			const response = await apiFetch('/api/foods', {
				method: 'POST',
				body: JSON.stringify({ name: 'Apple' })
			});

			expect(enqueue).toHaveBeenCalledWith(
				'POST',
				'/api/foods',
				{ name: 'Apple' },
				{ affectedTable: 'foods', affectedId: undefined }
			);
			expect(isQueued(response)).toBe(true);
			expect(response.status).toBe(200);
		});

		test("queues a day's properties under their date when offline", async () => {
			setOnline(false);

			await apiFetch('/api/day-properties', {
				method: 'PUT',
				body: JSON.stringify({ date: '2026-03-02', waterMl: 500 })
			});
			await apiFetch(
				new Request('http://localhost/api/day-properties', {
					method: 'PUT',
					body: JSON.stringify({ date: '2026-03-03', notes: 'rest day' })
				})
			);

			expect(vi.mocked(enqueue).mock.calls.map((call) => call[3])).toEqual([
				{ affectedTable: 'dayProperties', affectedId: '2026-03-02' },
				{ affectedTable: 'dayProperties', affectedId: '2026-03-03' }
			]);
		});

		test('queues DELETE request when offline', async () => {
			setOnline(false);

			const response = await apiFetch('/api/foods/f1', {
				method: 'DELETE'
			});

			expect(enqueue).toHaveBeenCalledWith('DELETE', '/api/foods/f1', {}, expect.any(Object));
			expect(isQueued(response)).toBe(true);
		});

		test('queues PATCH request when offline', async () => {
			setOnline(false);

			await apiFetch('/api/foods/f1', {
				method: 'PATCH',
				body: JSON.stringify({ name: 'Updated' })
			});

			expect(enqueue).toHaveBeenCalledWith(
				'PATCH',
				'/api/foods/f1',
				{ name: 'Updated' },
				{ affectedTable: 'foods', affectedId: 'f1' }
			);
		});

		test('throws TypeError for FormData body when offline', async () => {
			setOnline(false);

			await expect(
				apiFetch('/api/foods', {
					method: 'POST',
					body: new FormData()
				})
			).rejects.toThrow(TypeError);

			expect(enqueue).not.toHaveBeenCalled();
		});

		test('throws TypeError instead of queueing when the no-queue header is set', async () => {
			setOnline(false);

			await expect(
				apiFetch('/api/ai-tasks/t1', {
					method: 'PATCH',
					headers: { [NO_QUEUE_HEADER]: '1' },
					body: JSON.stringify({ status: 'dismissed' })
				})
			).rejects.toThrow(TypeError);

			const request = new Request('http://localhost/api/ai-tasks/t1', {
				method: 'POST',
				headers: { 'content-type': 'application/json', [NO_QUEUE_HEADER]: '1' },
				body: '{}'
			});
			await expect(apiFetch(request)).rejects.toThrow(TypeError);

			expect(enqueue).not.toHaveBeenCalled();
		});

		test('strips the no-queue header before sending online', async () => {
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValue(new Response('{}', { status: 200 }));

			await apiFetch('/api/ai-tasks/t1', {
				method: 'PATCH',
				headers: { [NO_QUEUE_HEADER]: '1' },
				body: '{}'
			});
			await apiFetch(
				new Request('http://localhost/api/ai-tasks/t1', {
					method: 'PATCH',
					headers: { [NO_QUEUE_HEADER]: '1' },
					body: '{}'
				})
			);

			const stringHeaders = fetchSpy.mock.calls[0][1]!.headers as Headers;
			expect(stringHeaders.has(NO_QUEUE_HEADER)).toBe(false);
			const sentRequest = fetchSpy.mock.calls[1][0] as Request;
			expect(sentRequest.headers.has(NO_QUEUE_HEADER)).toBe(false);
			fetchSpy.mockRestore();
		});

		test('queued response body contains { queued: true }', async () => {
			setOnline(false);

			const response = await apiFetch('/api/foods', {
				method: 'POST',
				body: JSON.stringify({ name: 'Test' })
			});

			const body = await response.json();
			expect(body).toEqual({ queued: true });
		});
	});

	// ── Request object tests ─────────────────────────────────────────────

	describe('Request object input', () => {
		test('passes Request through to fetch when online', async () => {
			setOnline(true);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			const request = new Request('http://localhost/api/foods', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Apple' })
			});
			const response = await apiFetch(request);

			expect(response.status).toBe(200);
			const [sent, init] = fetchSpy.mock.calls[0] as [Request, RequestInit];
			expect(sent).toBeInstanceOf(Request);
			expect(sent.url).toBe('http://localhost/api/foods');
			expect(sent.method).toBe('POST');
			expect(sent.headers.get('content-type')).toBe('application/json');
			expect(sent.headers.has('idempotency-key')).toBe(true);
			expect(await sent.text()).toBe(JSON.stringify({ name: 'Apple' }));
			expect(init).toEqual({ duplex: 'half', signal: expect.any(AbortSignal) });
		});

		test('queues Request when offline', async () => {
			setOnline(false);

			const request = new Request('http://localhost/api/foods', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Banana' })
			});
			const response = await apiFetch(request);

			expect(enqueue).toHaveBeenCalledWith(
				'POST',
				'http://localhost/api/foods',
				{ name: 'Banana' },
				{ affectedTable: 'foods', affectedId: undefined }
			);
			expect(isQueued(response)).toBe(true);
		});

		test('throws TypeError for FormData Request when offline', async () => {
			setOnline(false);

			const form = new FormData();
			form.append('file', new Blob(['test']), 'test.png');
			const request = new Request('http://localhost/api/images/upload', {
				method: 'POST',
				body: form
			});

			await expect(apiFetch(request)).rejects.toThrow(TypeError);
			expect(enqueue).not.toHaveBeenCalled();
		});

		test('does not queue GET Request when offline', async () => {
			setOnline(false);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			await apiFetch(new Request('http://localhost/api/foods'));

			const [sent, init] = fetchSpy.mock.calls[0] as [Request, RequestInit];
			expect(sent.url).toBe('http://localhost/api/foods');
			expect(sent.method).toBe('GET');
			expect(init).toEqual({ duplex: 'half', signal: expect.any(AbortSignal) });
			expect(enqueue).not.toHaveBeenCalled();
		});
	});

	// ── Online tests ─────────────────────────────────────────────────────

	describe('online behavior', () => {
		test('passes through to fetch when online', async () => {
			setOnline(true);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			const response = await apiFetch('/api/foods');

			expect(response.status).toBe(200);
			expect(fetchSpy).toHaveBeenCalledWith('/api/foods', {
				headers: expect.any(Headers),
				signal: expect.any(AbortSignal)
			});
		});

		test('sends the web client version headers on release builds', async () => {
			setOnline(true);
			vi.stubEnv('VITE_APP_VERSION', 'v1.52.0');
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			await apiFetch('/api/foods');

			const headers = (fetchSpy.mock.calls[0][1] as RequestInit).headers as Headers;
			expect(headers.get('x-client-platform')).toBe('web');
			expect(headers.get('x-client-version')).toBe('v1.52.0');
			vi.unstubAllEnvs();
		});

		test('omits version headers on dev builds without a release version', async () => {
			setOnline(true);
			vi.stubEnv('VITE_APP_VERSION', 'dev');
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			await apiFetch('/api/foods');

			const headers = (fetchSpy.mock.calls[0][1] as RequestInit).headers as Headers;
			expect(headers.has('x-client-platform')).toBe(false);
			vi.unstubAllEnvs();
		});

		test('passes options through to fetch', async () => {
			setOnline(true);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 200 }));

			await apiFetch('/api/foods', {
				method: 'POST',
				body: JSON.stringify({ name: 'Test' }),
				headers: { 'content-type': 'application/json' }
			});

			// Online writes still pass method/body through, plus the sync headers
			// (idempotency key + edit time) that make them dedupe-safe and LWW-aware.
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			const [url, init] = fetchSpy.mock.calls[0];
			expect(url).toBe('/api/foods');
			expect(init?.method).toBe('POST');
			expect(init?.body).toBe(JSON.stringify({ name: 'Test' }));
			const headers = new Headers(init?.headers);
			expect(headers.get('content-type')).toBe('application/json');
			expect(headers.get('idempotency-key')).toBeTruthy();
			expect(headers.get('x-client-edited-at')).toBeTruthy();
		});

		test('does not enqueue when online', async () => {
			setOnline(true);
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 201 }));

			await apiFetch('/api/foods', {
				method: 'POST',
				body: JSON.stringify({ name: 'Apple' })
			});

			expect(enqueue).not.toHaveBeenCalled();
		});
	});

	describe('failed online writes', () => {
		test('tag the thrown error with the idempotency key that was sent', async () => {
			setOnline(true);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockRejectedValueOnce(new TypeError('Failed to fetch'));

			const err = await apiFetch('/api/foods', { method: 'POST', body: '{}' }).catch((e) => e);

			const sent = new Headers((fetchSpy.mock.calls[0][1] as RequestInit).headers);
			expect(sentWriteHeaders(err).idempotencyKey).toBe(sent.get('idempotency-key'));
			expect(sentWriteHeaders(err).clientEditedAt).toBe(sent.get('x-client-edited-at'));
			expect(sentWriteHeaders(err).idempotencyKey).toBeTruthy();
		});

		test('sentWriteHeaders is empty for errors that were never tagged', () => {
			expect(sentWriteHeaders(new Error('x'))).toEqual({});
			expect(sentWriteHeaders(null)).toEqual({});
		});

		test.each([
			['a string URL', (url: string) => apiFetch(url, { method: 'PATCH', body: '{}' })],
			['a Request', (url: string) => apiFetch(new Request(url, { method: 'PATCH', body: '{}' }))]
		])('a write sent as %s keeps the headers it was answered for', async (_, send) => {
			setOnline(true);
			const fetchSpy = vi
				.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response('{}', { status: 503 }));

			const response = await send('http://localhost/api/foods/f1');

			const [input, init] = fetchSpy.mock.calls[0];
			const headers =
				input instanceof Request ? input.headers : new Headers((init as RequestInit).headers);
			expect(sentWriteHeaders(response)).toEqual({
				idempotencyKey: headers.get('idempotency-key'),
				clientEditedAt: headers.get('x-client-edited-at')
			});
			expect(sentWriteHeaders(response).idempotencyKey).toBeTruthy();
		});

		test('a read keeps no write headers', async () => {
			setOnline(true);
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 503 }));

			expect(sentWriteHeaders(await apiFetch('/api/foods'))).toEqual({});
			expect(sentWriteHeaders(new Response(null, { status: 503 }))).toEqual({});
		});
	});
});
