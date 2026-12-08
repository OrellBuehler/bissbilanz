import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createMockDB } from '../helpers/mock-db';

const { db, queueResults, reset, getCalls } = createMockDB();

const h = vi.hoisted(() => ({
	readVersioned: vi.fn(),
	updateFood: vi.fn(),
	recordSwissMatch: vi.fn()
}));

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/food-enrichment/enrich', () => ({ readVersioned: h.readVersioned }));
vi.mock('$lib/server/foods', () => ({ updateFood: h.updateFood }));
vi.mock('$lib/server/swiss-foods/adopt', () => ({ recordSwissMatch: h.recordSwissMatch }));

const { enrichFromSwiss, userSwissLang } = await import('$lib/server/food-enrichment/swiss');
type Stored = import('$lib/server/swiss-foods').StoredSwissFood;
type Service = import('$lib/server/swiss-foods').SwissFoodService;

const render = (value: SQL) => new PgDialect().sqlToQuery(value);

const RAW: Stored = {
	foodId: 290,
	lang: 'de',
	dbid: 351760,
	name: 'Hühnerei, ganz, roh',
	category: 'Eier',
	generic: true,
	nutrients: {
		calories: 140,
		protein: 12.6,
		carbs: 0.3,
		fat: 9.8,
		fiber: 0,
		vitaminB12: 1.31,
		iodine: 39,
		sodium: 150
	},
	dbVersion: 'V 7.1',
	fetchedAt: new Date()
};

const food = (overrides: Record<string, unknown> = {}) => ({
	id: 'food-1',
	name: 'Hühnerei',
	brand: null,
	barcode: null,
	servingSize: 100,
	servingUnit: 'g',
	calories: 140,
	protein: 12.6,
	carbs: 0.3,
	fat: 9.8,
	fiber: 0,
	sodium: 120,
	iodine: null,
	vitaminB12: null,
	version: '2026-12-08 10:00:00+00',
	...overrides
});

const hits = [
	{
		foodId: 410,
		dbid: 351180,
		name: 'Hühnereigelb, roh (Eidotter)',
		category: 'Eier',
		generic: true
	},
	{ foodId: 290, dbid: 351760, name: 'Hühnerei, ganz, roh', category: 'Eier', generic: true },
	{ foodId: 999, dbid: 1, name: 'Hühnerei, Marke', category: null, generic: false }
];

const service = (overrides: Partial<Record<keyof Service, unknown>> = {}) =>
	({
		search: vi.fn(),
		get: vi.fn(),
		hits: vi.fn(async () => ({ hits, unavailable: false })),
		records: vi.fn(async () => ({ foods: [RAW], unavailable: false })),
		...overrides
	}) as unknown as Service & Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
	reset();
	for (const fn of Object.values(h)) fn.mockReset();
	h.recordSwissMatch.mockResolvedValue(true);
});

describe('enrichFromSwiss', () => {
	test('fills the nutrients a generic food lacks from its match, without moving its edit clock', async () => {
		const swiss = service();
		h.readVersioned.mockResolvedValue(food());
		h.updateFood.mockResolvedValue({ success: true, data: { id: 'food-1' } });

		const outcome = await enrichFromSwiss('user-1', 'food-1', 'de', swiss);

		expect(outcome).toEqual({ status: 'updated', food: { id: 'food-1' } });
		expect(swiss.hits).toHaveBeenCalledWith('Hühnerei', 'de', { userId: 'enrich:user-1' });
		expect(swiss.records).toHaveBeenCalledWith([hits[1]], 'de', { userId: 'enrich:user-1' });
		const [userId, foodId, patch, clientEditedAt, options] = h.updateFood.mock.calls[0]!;
		expect([userId, foodId, clientEditedAt]).toEqual(['user-1', 'food-1', null]);
		expect(patch).toEqual({ vitaminB12: 1.31, iodine: 39 });
		expect(options.keepUpdatedAt).toBe(true);
		expect(render(options.where).params).toEqual(['2026-12-08 10:00:00+00']);
		expect(h.recordSwissMatch).toHaveBeenCalledWith('food-1', 290);
	});

	test('a match with nothing to add is recorded as unchanged', async () => {
		h.readVersioned.mockResolvedValue(food({ iodine: 30, vitaminB12: 1 }));
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({
			status: 'unchanged'
		});
		expect(h.updateFood).not.toHaveBeenCalled();
		expect(h.recordSwissMatch).toHaveBeenCalledWith('food-1', 290);
	});

	test('no confident match is recorded as checked, so the next run waits 30 days', async () => {
		h.readVersioned.mockResolvedValue(food({ calories: 400 }));
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({
			status: 'not_found'
		});
		expect(h.recordSwissMatch).toHaveBeenCalledWith('food-1', null);
	});

	test.each([{ brand: 'Migros Bio' }, { barcode: '7610000000000' }])(
		'a branded or packaged food (%o) is never matched and never sent to the database',
		async (overrides) => {
			const swiss = service();
			h.readVersioned.mockResolvedValue(food(overrides));
			expect(await enrichFromSwiss('user-1', 'food-1', 'de', swiss)).toEqual({
				status: 'not_found'
			});
			expect(swiss.hits).not.toHaveBeenCalled();
			expect(h.recordSwissMatch).toHaveBeenCalledWith('food-1', null);
		}
	);

	test('an outage records nothing, so the next run asks again', async () => {
		h.readVersioned.mockResolvedValue(food());
		const down = service({ hits: vi.fn(async () => ({ hits: [], unavailable: true })) });
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', down)).toEqual({
			status: 'unavailable'
		});
		const partly = service({ records: vi.fn(async () => ({ foods: [], unavailable: true })) });
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', partly)).toEqual({
			status: 'unavailable'
		});
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
		expect(h.updateFood).not.toHaveBeenCalled();
	});

	test('a deleted food is gone', async () => {
		h.readVersioned.mockResolvedValue(undefined);
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({ status: 'gone' });
	});

	test('a food edited during the lookup is read again and merged against the new version', async () => {
		h.readVersioned
			.mockResolvedValueOnce(food())
			.mockResolvedValueOnce(food({ iodine: 30, version: 'v2' }));
		h.updateFood
			.mockResolvedValueOnce({ success: true, data: undefined })
			.mockResolvedValueOnce({ success: true, data: { id: 'food-1' } });

		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toMatchObject({
			status: 'updated'
		});
		expect(h.updateFood.mock.calls[1]![2]).toEqual({ vitaminB12: 1.31 });
		expect(render(h.updateFood.mock.calls[1]![4].where).params).toEqual(['v2']);
	});

	test('a rename or deletion during the lookup ends the attempt without recording', async () => {
		h.updateFood.mockResolvedValue({ success: true, data: undefined });
		h.readVersioned.mockResolvedValueOnce(food()).mockResolvedValueOnce(food({ name: 'Ei' }));
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({
			status: 'skipped'
		});
		h.readVersioned.mockResolvedValueOnce(food()).mockResolvedValueOnce(undefined);
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({ status: 'gone' });
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
	});

	test('gives up after three lost races', async () => {
		h.readVersioned.mockResolvedValue(food());
		h.updateFood.mockResolvedValue({ success: true, data: undefined });
		expect(await enrichFromSwiss('user-1', 'food-1', 'de', service())).toEqual({
			status: 'skipped'
		});
		expect(h.updateFood).toHaveBeenCalledTimes(3);
	});

	test('a refused write surfaces', async () => {
		h.readVersioned.mockResolvedValue(food());
		h.updateFood.mockResolvedValue({ success: false, error: new Error('invalid') });
		await expect(enrichFromSwiss('user-1', 'food-1', 'de', service())).rejects.toThrow('invalid');
	});
});

describe('userSwissLang', () => {
	test('is the app language of the user, English when unknown', async () => {
		queueResults([[{ locale: 'de' }], []]);
		expect(await userSwissLang('user-1')).toBe('de');
		expect(render(getCalls().find((call) => call.method === 'where')!.args[0]).params).toEqual([
			'user-1'
		]);
		expect(await userSwissLang('user-2')).toBe('en');
	});
});
