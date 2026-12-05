import { describe, expect, test, beforeEach } from 'vitest';
import { db } from '$lib/db';
import {
	enqueue,
	drainQueue,
	markFailed,
	listFailed,
	retryFailed,
	discardFailed,
	countFailed,
	releaseStrandedDependents,
	DEPENDENCY_FAILED_REASON
} from '$lib/stores/offline-queue';

const FOOD = 'f0000000-0000-4000-8000-000000000001';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';
const WEIGHT = 'w0000000-0000-4000-8000-000000000001';
const SUPPLEMENT = '50000000-0000-4000-8000-000000000001';
const DAY = '2026-03-02';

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

	test('a rejected edit parks only itself, not the entries logging that food', async () => {
		await enqueue(
			'PATCH',
			`/api/foods/${FOOD}`,
			{ barcode: '4000000000001' },
			{ affectedTable: 'foods', affectedId: FOOD }
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ foodId: FOOD, mealType: 'Lunch', servings: 1, date: DAY },
			{ affectedTable: 'foodEntries', affectedId: ENTRY }
		);
		await enqueue('DELETE', `/api/foods/${FOOD}`, {}, { affectedTable: 'foods', affectedId: FOOD });

		const [edit] = await drainQueue();
		expect(await markFailed(edit.id!, 'duplicate barcode')).toEqual([edit.id]);

		expect((await drainQueue()).map((i) => `${i.method} ${i.url}`)).toEqual([
			'POST /api/entries',
			`DELETE /api/foods/${FOOD}`
		]);
	});

	test("a rejected day-properties write leaves that day's entries and weight alone", async () => {
		await enqueue(
			'PUT',
			'/api/day-properties',
			{ date: DAY, waterMl: -1 },
			{ affectedTable: 'dayProperties', affectedId: DAY }
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ quickName: 'Soup', quickCalories: 300, mealType: 'Lunch', servings: 1, date: DAY },
			{ affectedTable: 'foodEntries', affectedId: ENTRY }
		);
		await enqueue(
			'POST',
			'/api/weight',
			{ weightKg: 70, entryDate: DAY },
			{ affectedTable: 'weightEntries', affectedId: WEIGHT }
		);

		const [dayWrite] = await drainQueue();
		await markFailed(dayWrite.id!, 'HTTP 400');

		expect(await drainQueue()).toHaveLength(2);
		expect(await countFailed()).toBe(1);
	});

	test('a log of an existing supplement is not a create', async () => {
		await enqueue(
			'POST',
			`/api/supplements/${SUPPLEMENT}/log`,
			{ date: DAY },
			{ affectedTable: 'supplements', affectedId: SUPPLEMENT }
		);
		await enqueue(
			'PATCH',
			`/api/supplements/${SUPPLEMENT}`,
			{ name: 'Iron' },
			{ affectedTable: 'supplements', affectedId: SUPPLEMENT }
		);

		const [log] = await drainQueue();
		await markFailed(log.id!, 'HTTP 400');

		expect((await drainQueue()).map((i) => i.method)).toEqual(['PATCH']);
	});

	test('a failed create takes down only writes naming its exact id', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: 'f1' }
		);
		await enqueue('POST', '/api/entries', { foodId: 'f10', servings: 1 });
		await enqueue('PATCH', '/api/foods/f10', { name: 'Quark' });
		await enqueue('POST', '/api/recipes', { name: 'Bowl', ingredients: [{ foodId: 'f1' }] });
		await enqueue('PATCH', '/api/foods/f1?force=true', {});

		const [create] = await drainQueue();
		const deadLettered = await markFailed(create.id!, 'HTTP 400');

		expect(deadLettered).toHaveLength(3);
		expect((await drainQueue()).map((i) => `${i.method} ${i.url}`)).toEqual([
			'POST /api/entries',
			'PATCH /api/foods/f10'
		]);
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

describe('releasing writes parked by the old cascade', () => {
	beforeEach(async () => {
		await db.syncQueue.clear();
	});

	const park = async (
		method: string,
		url: string,
		body: object,
		reason: string,
		meta: { affectedTable: string; affectedId: string }
	) => {
		await enqueue(method, url, body, meta);
		const item = await db.syncQueue.orderBy('id').last();
		await db.syncQueue.update(item!.id!, { failedAt: 1, failureReason: reason });
	};

	test('returns writes stranded behind a rejected edit to the queue', async () => {
		await park('PATCH', `/api/foods/${FOOD}`, { barcode: '1' }, 'duplicate barcode', {
			affectedTable: 'foods',
			affectedId: FOOD
		});
		await park('POST', '/api/entries', { foodId: FOOD, date: DAY }, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});
		await park('PATCH', `/api/entries/${ENTRY}`, { servings: 2 }, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});

		expect(await releaseStrandedDependents()).toBe(2);

		const live = await drainQueue();
		expect(live.map((i) => `${i.method} ${i.url}`)).toEqual([
			'POST /api/entries',
			`PATCH /api/entries/${ENTRY}`
		]);
		expect(live.map((i) => [i.failedAt, i.failureReason])).toEqual([
			[undefined, undefined],
			[undefined, undefined]
		]);
		expect((await listFailed()).map((f) => f.failureReason)).toEqual(['duplicate barcode']);
	});

	test('returns writes stranded behind a rejected day-properties write', async () => {
		await park('PUT', '/api/day-properties', { date: DAY }, 'HTTP 400', {
			affectedTable: 'dayProperties',
			affectedId: DAY
		});
		await park('POST', '/api/weight', { weightKg: 70, entryDate: DAY }, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'weightEntries',
			affectedId: WEIGHT
		});

		expect(await releaseStrandedDependents()).toBe(1);
		expect((await drainQueue()).map((i) => i.url)).toEqual(['/api/weight']);
	});

	test('keeps the dependents of a failed create parked, down the chain', async () => {
		await park('POST', '/api/foods', { name: 'Skyr' }, 'HTTP 400', {
			affectedTable: 'foods',
			affectedId: FOOD
		});
		await park('POST', '/api/entries', { foodId: FOOD, date: DAY }, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});
		await park('DELETE', `/api/entries/${ENTRY}`, {}, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});

		expect(await releaseStrandedDependents()).toBe(0);
		expect(await countFailed()).toBe(3);
	});

	test('returns the dependents of a create that is queued again, behind it', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: FOOD }
		);
		await park('POST', '/api/entries', { foodId: FOOD, date: DAY }, DEPENDENCY_FAILED_REASON, {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});

		expect(await releaseStrandedDependents()).toBe(1);
		expect((await drainQueue()).map((i) => i.url)).toEqual(['/api/foods', '/api/entries']);
	});

	test('leaves writes parked for their own reason alone', async () => {
		await park('POST', '/api/entries', { foodId: FOOD, date: DAY }, 'HTTP 422', {
			affectedTable: 'foodEntries',
			affectedId: ENTRY
		});

		expect(await releaseStrandedDependents()).toBe(0);
		expect(await countFailed()).toBe(1);
	});
});
