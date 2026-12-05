import 'fake-indexeddb/auto';
import { describe, expect, test, beforeEach, vi } from 'vitest';
import { db } from '../../src/lib/db/index';
import {
	enqueue,
	drainQueue,
	removeFromQueue,
	clearQueue,
	setDrainRequester,
	hasLiveWrites,
	backoffDelay,
	isTransientStatus
} from '../../src/lib/stores/offline-queue';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('enqueue', () => {
	test('stores method, url, and serialized body', async () => {
		await enqueue('POST', '/api/foods', { name: 'Apple' });

		const items = await db.syncQueue.toArray();
		expect(items).toHaveLength(1);
		expect(items[0].method).toBe('POST');
		expect(items[0].url).toBe('/api/foods');
		expect(items[0].body).toBe(JSON.stringify({ name: 'Apple' }));
	});

	test('sets createdAt timestamp', async () => {
		const before = Date.now();
		await enqueue('POST', '/api/foods', { name: 'Apple' });
		const after = Date.now();

		const items = await db.syncQueue.toArray();
		expect(items[0].createdAt).toBeGreaterThanOrEqual(before);
		expect(items[0].createdAt).toBeLessThanOrEqual(after);
	});

	test('stores metadata when provided', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Apple' },
			{
				affectedTable: 'foods',
				affectedId: 'f1'
			}
		);

		const items = await db.syncQueue.toArray();
		expect(items[0].affectedTable).toBe('foods');
		expect(items[0].affectedId).toBe('f1');
	});

	test('stores undefined metadata fields when meta is omitted', async () => {
		await enqueue('POST', '/api/foods', { name: 'Apple' });

		const items = await db.syncQueue.toArray();
		expect(items[0].affectedTable).toBeUndefined();
		expect(items[0].affectedId).toBeUndefined();
	});

	test('stores partial metadata', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Apple' },
			{
				affectedTable: 'foods'
			}
		);

		const items = await db.syncQueue.toArray();
		expect(items[0].affectedTable).toBe('foods');
		expect(items[0].affectedId).toBeUndefined();
	});

	test('serializes complex body objects', async () => {
		const body = {
			name: 'Oatmeal',
			ingredients: [{ foodId: 'f1', quantity: 50 }],
			totalServings: 2
		};
		await enqueue('POST', '/api/recipes', body);

		const items = await db.syncQueue.toArray();
		expect(JSON.parse(items[0].body)).toEqual(body);
	});

	test('serializes empty body', async () => {
		await enqueue('DELETE', '/api/foods/f1', {});

		const items = await db.syncQueue.toArray();
		expect(items[0].body).toBe('{}');
	});

	test('keeps the idempotency key and edit time of a write that already went out once', async () => {
		await enqueue(
			'PATCH',
			'/api/foods/f1',
			{ name: 'Apple' },
			{ idempotencyKey: 'key-1', clientEditedAt: '2026-03-01T08:00:00.000Z' }
		);

		const [item] = await db.syncQueue.toArray();
		expect(item.idempotencyKey).toBe('key-1');
		expect(item.clientEditedAt).toBe('2026-03-01T08:00:00.000Z');
	});

	test('stamps a new key and the current time otherwise, due at once', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(Date.UTC(2026, 2, 2, 12, 0, 0));
		try {
			await enqueue('POST', '/api/foods', { name: 'A' });
			await enqueue('POST', '/api/foods', { name: 'B' });
		} finally {
			vi.useRealTimers();
		}

		const [a, b] = await db.syncQueue.toArray();
		expect(a.idempotencyKey).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);
		expect(b.idempotencyKey).not.toBe(a.idempotencyKey);
		expect(a).toMatchObject({
			clientEditedAt: '2026-03-02T12:00:00.000Z',
			retryCount: 0,
			nextAttemptAt: 0
		});
	});

	test('auto-increments id', async () => {
		await enqueue('POST', '/api/foods', { name: 'A' });
		await enqueue('POST', '/api/foods', { name: 'B' });

		const items = await db.syncQueue.toArray();
		expect(items[0].id).toBeTruthy();
		expect(items[1].id).toBeTruthy();
		expect(items[1].id).toBeGreaterThan(items[0].id!);
	});

	test('every queued write asks the sync loop to drain', async () => {
		const request = vi.fn();
		setDrainRequester(request);

		await enqueue('POST', '/api/foods', { name: 'A' });
		expect(request).toHaveBeenCalledTimes(1);
		expect(await db.syncQueue.count()).toBe(1);

		await enqueue('POST', '/api/foods', { name: 'B' }, { nextAttemptAt: Date.now() + 60_000 });
		expect(request).toHaveBeenCalledTimes(2);
	});

	test('a write that failed once waits out its backoff in the place it was started', async () => {
		await enqueue('POST', '/api/foods', { name: 'A' });
		const gate = Date.now() + 60_000;
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'B' },
			{ retryCount: 1, nextAttemptAt: gate, createdAt: 1 }
		);

		const [retry, plain] = await db.syncQueue.orderBy('createdAt').toArray();
		expect(retry).toMatchObject({ body: '{"name":"B"}', createdAt: 1, retryCount: 1 });
		expect(retry.nextAttemptAt).toBe(gate);
		expect(plain.body).toBe('{"name":"A"}');
		expect(await drainQueue()).toEqual([]);
	});

	test('a parked write does not count as waiting', async () => {
		expect(await hasLiveWrites()).toBe(false);
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/a',
			body: '{}',
			createdAt: 1,
			failedAt: 1,
			failureReason: 'HTTP 400'
		});
		expect(await hasLiveWrites()).toBe(false);

		await enqueue('POST', '/api/b', {}, { nextAttemptAt: Date.now() + 60_000 });
		expect(await hasLiveWrites()).toBe(true);
	});
});

describe('retry rules', () => {
	test('backoff doubles from 2 s and adds up to a second of jitter', () => {
		const random = vi.spyOn(Math, 'random').mockReturnValue(0);
		expect([1, 2, 3, 4].map(backoffDelay)).toEqual([2000, 4000, 8000, 16000]);
		random.mockReturnValue(0.9995);
		expect(backoffDelay(1)).toBe(2999);
		random.mockRestore();
	});

	test.each([
		[500, true],
		[503, true],
		[599, true],
		[408, true],
		[425, true],
		[429, true],
		[400, false],
		[401, false],
		[404, false],
		[409, false],
		[422, false],
		[499, false]
	])('%i is transient: %s', (status, transient) => {
		expect(isTransientStatus(status)).toBe(transient);
	});
});

describe('drainQueue', () => {
	test('returns items ordered by createdAt', async () => {
		await enqueue('POST', '/api/foods', { name: 'Second' });
		// Insert with earlier timestamp directly
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/foods',
			body: '{"name":"First"}',
			createdAt: 1
		});

		const items = await drainQueue();
		expect(items).toHaveLength(2);
		expect(items[0].createdAt).toBeLessThan(items[1].createdAt);
	});

	test('returns empty array when queue is empty', async () => {
		const items = await drainQueue();
		expect(items).toEqual([]);
	});

	test('an item whose backoff ends this very moment is due', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(10_000);
		try {
			await db.syncQueue.bulkAdd([
				{ method: 'POST', url: '/api/a', body: '{}', createdAt: 1, nextAttemptAt: 10_000 },
				{ method: 'POST', url: '/api/b', body: '{}', createdAt: 2, nextAttemptAt: 10_001 },
				{ method: 'POST', url: '/api/c', body: '{}', createdAt: 3, nextAttemptAt: 0 }
			]);

			const items = await drainQueue();

			expect(items.map((i) => i.url)).toEqual(['/api/a']);
		} finally {
			vi.useRealTimers();
		}
	});

	test('limits to 50 items', async () => {
		for (let i = 0; i < 55; i++) {
			await db.syncQueue.add({
				method: 'POST',
				url: '/api/foods',
				body: '{}',
				createdAt: i
			});
		}

		const items = await drainQueue();
		expect(items).toHaveLength(50);
	});
});

describe('removeFromQueue', () => {
	test('removes specific item by id', async () => {
		await enqueue('POST', '/api/foods', { name: 'A' });
		await enqueue('POST', '/api/foods', { name: 'B' });

		const items = await db.syncQueue.toArray();
		await removeFromQueue(items[0].id!);

		const remaining = await db.syncQueue.toArray();
		expect(remaining).toHaveLength(1);
		expect(JSON.parse(remaining[0].body).name).toBe('B');
	});
});

describe('clearQueue', () => {
	test('removes all items', async () => {
		await enqueue('POST', '/api/foods', { name: 'A' });
		await enqueue('POST', '/api/foods', { name: 'B' });

		await clearQueue();

		const items = await db.syncQueue.toArray();
		expect(items).toHaveLength(0);
	});
});
