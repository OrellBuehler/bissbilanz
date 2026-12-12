import 'fake-indexeddb/auto';
import type { Observable } from 'dexie';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../../src/lib/db/index';
import type { DexieSupplement } from '../../src/lib/db/types';

vi.mock('$lib/api/client', () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

import { supplementService } from '../../src/lib/services/supplement-service.svelte';

const supplement = (id: string, overrides: Partial<DexieSupplement>): DexieSupplement =>
	({
		id,
		userId: 'user-1',
		name: id,
		scheduleType: 'daily',
		scheduleDays: null,
		scheduleStartDate: null,
		isActive: true,
		sortOrder: 0,
		timeOfDay: null,
		...overrides
	}) as DexieSupplement;

const firstValue = <T>(observable: Observable<T>) =>
	new Promise<T>((resolve, reject) => {
		const sub = observable.subscribe({
			next: (value) => {
				sub.unsubscribe();
				resolve(value);
			},
			error: reject
		});
	});

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('supplementService.checklist', () => {
	test('lists only the active supplements due that day', async () => {
		await db.supplements.bulkPut([
			supplement('daily', {}),
			supplement('sundays', { scheduleType: 'weekly', scheduleDays: [0] }),
			supplement('inactive', { isActive: false })
		]);

		const thursday = await firstValue(supplementService.checklist('2026-12-11'));
		const sunday = await firstValue(supplementService.checklist('2026-12-13'));

		expect(thursday.map((item) => item.supplement.id)).toEqual(['daily']);
		expect(sunday.map((item) => item.supplement.id).sort()).toEqual(['daily', 'sundays']);
	});
});
