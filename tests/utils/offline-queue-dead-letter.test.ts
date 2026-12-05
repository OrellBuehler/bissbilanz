import { describe, expect, test, beforeEach } from 'vitest';
import { db } from '$lib/db';
import {
	enqueue,
	drainQueue,
	markFailed,
	listFailed,
	retryFailed,
	discardFailed,
	countFailed
} from '$lib/stores/offline-queue';

describe('offline queue dead-letter', () => {
	beforeEach(async () => {
		await db.syncQueue.clear();
	});

	test('markFailed parks the item: excluded from drainQueue, counted as failed', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		const [item] = await drainQueue();
		await markFailed(item.id!, 'HTTP 500');
		expect(await drainQueue()).toHaveLength(0);
		expect(await countFailed()).toBe(1);
		const [failed] = await listFailed();
		expect(failed.failureReason).toBe('HTTP 500');
	});

	test('retryFailed returns parked items to the active queue', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		const [item] = await drainQueue();
		await markFailed(item.id!, 'HTTP 500');
		await retryFailed();
		const [retried] = await drainQueue();
		expect(retried.failedAt).toBeUndefined();
		expect(retried.failureReason).toBeUndefined();
		expect(await countFailed()).toBe(0);
	});

	test('listFailed leaves out live items', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/foods', { b: 2 });
		const [first] = await drainQueue();
		await markFailed(first.id!, 'HTTP 422');

		expect((await listFailed()).map((f) => f.url)).toEqual(['/api/entries']);
	});

	test('parking an item twice keeps the first reason and parks nothing more', async () => {
		await enqueue(
			'POST',
			'/api/entries',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'temp-1' }
		);
		const [item] = await drainQueue();
		await markFailed(item.id!, 'HTTP 422');

		expect(await markFailed(item.id!, 'HTTP 500')).toEqual([]);
		expect((await listFailed()).map((f) => f.failureReason)).toEqual(['HTTP 422']);
	});

	test('parking an item that is no longer queued leaves the queue alone', async () => {
		await enqueue('POST', '/api/entries', {});
		const [item] = await drainQueue();
		await db.syncQueue.clear();

		await markFailed(item.id!, 'HTTP 400');

		expect(await db.syncQueue.count()).toBe(0);
	});

	test('the cascade follows a temp id named only in a body, and on through the chain', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: 'temp-food' }
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ foodId: 'temp-food', servings: 1 },
			{ affectedTable: 'foodEntries', affectedId: 'temp-entry' }
		);
		await enqueue(
			'PATCH',
			'/api/entries/temp-entry',
			{ servings: 2 },
			{ affectedTable: 'foodEntries', affectedId: 'temp-entry' }
		);
		await enqueue('POST', '/api/entries', { foodId: 'other', servings: 1 });

		const [create] = await drainQueue();
		const deadLettered = await markFailed(create.id!, 'HTTP 400');

		expect(deadLettered).toHaveLength(3);
		expect((await drainQueue()).map((i) => i.body)).toEqual(['{"foodId":"other","servings":1}']);
	});

	test('discardFailed deletes only parked items', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/foods', { b: 2 });
		const [first] = await drainQueue();
		await markFailed(first.id!, 'HTTP 422');
		await discardFailed();
		expect(await db.syncQueue.count()).toBe(1);
		expect(await countFailed()).toBe(0);
	});

	test("markFailed cascades to queued items referencing the failed item's temp id", async () => {
		await enqueue(
			'POST',
			'/api/entries',
			{ foodId: 'x' },
			{ affectedTable: 'entries', affectedId: 'temp-1' }
		);
		await enqueue(
			'PATCH',
			'/api/entries/temp-1',
			{ amount: 2 },
			{ affectedTable: 'entries', affectedId: 'temp-1' }
		);
		await enqueue(
			'DELETE',
			'/api/entries/temp-1',
			{},
			{ affectedTable: 'entries', affectedId: 'temp-1' }
		);
		// Unrelated queued item — must not be swept up in the cascade.
		await enqueue('POST', '/api/foods', { name: 'unrelated' }, { affectedTable: 'foods' });

		const [create] = await drainQueue();
		const deadLettered = await markFailed(create.id!, 'HTTP 500');

		expect(deadLettered).toHaveLength(3);
		expect(await drainQueue()).toHaveLength(1);
		expect(await countFailed()).toBe(3);

		const failed = await listFailed();
		const create1 = failed.find((f) => f.method === 'POST' && f.url === '/api/entries');
		const patch = failed.find((f) => f.method === 'PATCH');
		const del = failed.find((f) => f.method === 'DELETE');

		expect(create1?.failureReason).toBe('HTTP 500');
		expect(patch?.failureReason).toBe('depends on a change that failed');
		expect(del?.failureReason).toBe('depends on a change that failed');
	});
});
