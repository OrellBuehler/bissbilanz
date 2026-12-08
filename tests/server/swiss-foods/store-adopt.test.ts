import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createMockDB } from '../../helpers/mock-db';

const { db, queueResults, reset, getCalls, setError } = createMockDB();
const createFood = vi.hoisted(() => vi.fn());

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/foods', () => ({ createFood }));

const { postgresSwissFoodStore } = await import('$lib/server/swiss-foods/store');
const { adoptSwissFood, recordSwissMatch } = await import('$lib/server/swiss-foods/adopt');
const { swissFoodMatches, swissFoodSearches, swissFoods } = await import('$lib/server/schema');

const render = (value: SQL) => new PgDialect().sqlToQuery(value);
const call = (method: string) => getCalls().find((entry) => entry.method === method);

const egg = {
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
		vitaminC: 0,
		iron: null
	},
	dbVersion: 'V 7.1',
	fetchedAt: new Date('2026-12-08T00:00:00Z')
};

beforeEach(() => {
	reset();
	createFood.mockReset();
});

describe('postgresSwissFoodStore', () => {
	test('reads a search by query and language', async () => {
		queueResults([[{ query: 'ei', lang: 'de', results: [] }], []]);
		expect(await postgresSwissFoodStore.getSearch('ei', 'de')).toMatchObject({ query: 'ei' });
		expect(call('from')!.args[0]).toBe(swissFoodSearches);
		expect(render(call('where')!.args[0]).params).toEqual(['ei', 'de']);
		expect(await postgresSwissFoodStore.getSearch('xx', 'de')).toBeNull();
	});

	test('upserts a search and a food on their keys', async () => {
		const search = {
			query: 'ei',
			lang: 'de',
			results: [],
			dbVersion: 'V 7.1',
			fetchedAt: new Date()
		};
		await postgresSwissFoodStore.putSearch(search);
		expect(call('insert')!.args[0]).toBe(swissFoodSearches);
		expect(call('values')!.args[0]).toEqual(search);
		expect(call('onConflictDoUpdate')!.args[0]).toMatchObject({
			target: [swissFoodSearches.query, swissFoodSearches.lang],
			set: { results: [], dbVersion: 'V 7.1', fetchedAt: search.fetchedAt }
		});

		reset();
		await postgresSwissFoodStore.putFood(egg);
		expect(call('insert')!.args[0]).toBe(swissFoods);
		expect(call('onConflictDoUpdate')!.args[0]).toMatchObject({
			target: [swissFoods.foodId, swissFoods.lang],
			set: { dbid: 351760, name: egg.name, nutrients: egg.nutrients, dbVersion: 'V 7.1' }
		});
	});

	test('reads every language of the foods asked for, and nothing for none', async () => {
		queueResults([[egg]]);
		expect(await postgresSwissFoodStore.getFoods([290])).toEqual([egg]);
		expect(render(call('where')!.args[0]).params).toEqual([290]);
		reset();
		expect(await postgresSwissFoodStore.getFoods([])).toEqual([]);
		expect(getCalls()).toEqual([]);
	});

	test('purges the searches fetched before a time and says how many', async () => {
		const before = new Date('2026-11-08T00:00:00Z');
		queueResults([[{ query: 'ei' }, { query: 'apfel' }]]);
		expect(await postgresSwissFoodStore.purgeSearches(before)).toBe(2);
		expect(call('delete')!.args[0]).toBe(swissFoodSearches);
		const where = render(call('where')!.args[0]);
		expect(where.sql).toBe('"swiss_food_searches"."fetched_at" < $1');
		expect(where.params).toEqual([before.toISOString()]);
	});
});

describe('recordSwissMatch', () => {
	test('stores the comparison and renews it on the next one', async () => {
		expect(await recordSwissMatch('food-1', 290)).toBe(true);
		expect(call('insert')!.args[0]).toBe(swissFoodMatches);
		expect(call('values')!.args[0]).toEqual({ foodId: 'food-1', swissFoodId: 290 });
		expect(call('onConflictDoUpdate')!.args[0]).toMatchObject({
			target: swissFoodMatches.foodId,
			set: { swissFoodId: 290 }
		});
	});

	test('a food deleted in the meantime is nothing to record; other errors surface', async () => {
		const cause = Object.assign(new Error('violates foreign key'), {
			name: 'PostgresError',
			code: '23503',
			constraint_name: 'swiss_food_matches_food_id_foods_id_fk'
		});
		setError(new Error('insert failed', { cause }));
		expect(await recordSwissMatch('gone', null)).toBe(false);
		setError(new Error('connection lost'));
		await expect(recordSwissMatch('food-1', null)).rejects.toThrow('connection lost');
	});
});

describe('adoptSwissFood', () => {
	test('creates a per-100 g food with the source as brand and records the match', async () => {
		queueResults([[]]);
		createFood.mockResolvedValue({ success: true, data: { id: 'food-1', name: egg.name } });
		const result = await adoptSwissFood('user-1', egg);
		expect(result).toEqual({
			success: true,
			data: { food: { id: 'food-1', name: egg.name }, created: true }
		});
		expect(createFood).toHaveBeenCalledWith('user-1', {
			name: 'Hühnerei, ganz, roh',
			brand: 'Schweizer Nährwertdatenbank, BLV',
			servingSize: 100,
			servingUnit: 'g',
			calories: 140,
			protein: 12.6,
			carbs: 0.3,
			fat: 9.8,
			fiber: 0,
			vitaminB12: 1.31,
			vitaminC: 0
		});
		expect(call('values')!.args[0]).toEqual({ foodId: 'food-1', swissFoodId: 290 });
	});

	test('the same food adopted again is the copy the user has', async () => {
		queueResults([[{ id: 'food-1', name: egg.name, calories: 140.00001 }]]);
		const result = await adoptSwissFood('user-1', egg);
		expect(result).toMatchObject({
			success: true,
			data: { created: false, food: { id: 'food-1' } }
		});
		expect(createFood).not.toHaveBeenCalled();
		expect(render(call('where')!.args[0]).params).toEqual([
			'user-1',
			'food',
			'Hühnerei, ganz, roh',
			'Schweizer Nährwertdatenbank, BLV'
		]);
	});

	test('a refused create is returned as it is', async () => {
		queueResults([[]]);
		const error = new Error('invalid');
		createFood.mockResolvedValue({ success: false, error });
		expect(await adoptSwissFood('user-1', egg)).toEqual({ success: false, error });
		expect(call('insert')).toBeUndefined();
	});
});
