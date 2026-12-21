import 'fake-indexeddb/auto';
import type { Observable } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../../src/lib/db/index';
import type { DexieSupplement } from '../../src/lib/db/types';

vi.mock('$lib/api/client', () => ({
	api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }
}));

import { supplementService } from '../../src/lib/services/supplement-service.svelte';

const supplement = (id: string, overrides: Partial<DexieSupplement>): DexieSupplement =>
	({
		id,
		userId: 'user-1',
		name: id,
		scheduleRule: null,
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

const ingredients: never[] = [];

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	vi.stubGlobal('navigator', { onLine: false });
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('supplementService checklist with recurrence rules', () => {
	test('lists a supplement on the days its rule is due', async () => {
		await db.supplements.bulkPut([
			supplement('every-other-week', {
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
				scheduleType: 'specific_days',
				scheduleDays: [1, 4],
				scheduleStartDate: '2026-12-07'
			}),
			supplement('month-end', { scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=-1' }),
			supplement('legacy', { scheduleType: 'weekly', scheduleDays: [4] })
		]);

		const ids = async (day: string) =>
			(await firstValue(supplementService.checklist(day))).map((item) => item.supplement.id).sort();

		expect(await ids('2026-12-10')).toEqual(['every-other-week', 'legacy']);
		expect(await ids('2026-12-17')).toEqual(['legacy']);
		expect(await ids('2026-12-21')).toEqual(['every-other-week']);
		expect(await ids('2027-01-31')).toEqual(['month-end']);
	});
});

describe('supplementService writes with a schedule', () => {
	test('a created supplement is stored with its canonical rule and the legacy fields it maps to', async () => {
		await supplementService.create({
			name: 'Zinc',
			scheduleRule: 'rrule:freq=weekly;interval=2;byday=th,mo',
			scheduleStartDate: '2026-12-07',
			ingredients
		});

		const [stored] = await db.supplements.toArray();
		expect(stored).toMatchObject({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4],
			scheduleStartDate: '2026-12-07'
		});
		const [queued] = await db.syncQueue.toArray();
		expect(JSON.parse(queued.body as string)).toMatchObject({
			scheduleRule: 'rrule:freq=weekly;interval=2;byday=th,mo'
		});
	});

	test('a created supplement with legacy fields only leaves the rule to its readers', async () => {
		await supplementService.create({
			name: 'Iron',
			scheduleType: 'specific_days',
			scheduleDays: [2],
			ingredients
		});

		const [stored] = await db.supplements.toArray();
		expect(stored).toMatchObject({
			scheduleRule: null,
			scheduleType: 'specific_days',
			scheduleDays: [2]
		});
	});

	test('a created supplement with neither is daily', async () => {
		await supplementService.create({ name: 'Plain', ingredients });

		const [stored] = await db.supplements.toArray();
		expect(stored).toMatchObject({ scheduleRule: null, scheduleType: 'daily', scheduleDays: null });
	});

	test('an update with a rule replaces the stored rule and the legacy fields', async () => {
		await db.supplements.put(
			supplement('s1', { scheduleType: 'weekly', scheduleDays: [1], scheduleRule: null })
		);

		await supplementService.update('s1', { scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=15,-1' });

		expect(await db.supplements.get('s1')).toMatchObject({
			scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=15,-1',
			scheduleType: 'daily',
			scheduleDays: null
		});
	});

	test('an update with legacy fields only drops the stored rule', async () => {
		await db.supplements.put(
			supplement('s1', {
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
				scheduleType: 'specific_days',
				scheduleDays: [1]
			})
		);

		await supplementService.update('s1', { scheduleType: 'every_other_day' });

		expect(await db.supplements.get('s1')).toMatchObject({
			scheduleRule: null,
			scheduleType: 'every_other_day',
			scheduleDays: [1]
		});
	});

	test('an update without schedule fields keeps the stored schedule', async () => {
		await db.supplements.put(
			supplement('s1', {
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
				scheduleType: 'specific_days',
				scheduleDays: [1]
			})
		);

		await supplementService.update('s1', { name: 'Renamed' });

		expect(await db.supplements.get('s1')).toMatchObject({
			name: 'Renamed',
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
			scheduleType: 'specific_days',
			scheduleDays: [1]
		});
	});

	test('an unreadable rule changes nothing on the device', async () => {
		await db.supplements.put(supplement('s1', { scheduleRule: 'FREQ=DAILY;INTERVAL=3' }));

		await supplementService.update('s1', { scheduleRule: 'FREQ=YEARLY' });

		expect(await db.supplements.get('s1')).toMatchObject({ scheduleRule: 'FREQ=DAILY;INTERVAL=3' });
	});
});
