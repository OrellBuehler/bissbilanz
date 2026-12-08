import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SwissSearchHit } from '$lib/server/schema';

const h = vi.hoisted(() => ({
	captureException: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: h.captureException,
	addBreadcrumb: h.addBreadcrumb
}));
vi.mock('$lib/server/db', () => ({ getDB: vi.fn() }));

const {
	SWISS_CACHE_TTL_MS,
	SwissFoodDatabaseError,
	createSwissFoodService,
	isSwissSourceName,
	swissLang,
	toSwissFoodProduct
} = await import('$lib/server/swiss-foods');
type Stored = import('$lib/server/swiss-foods').StoredSwissFood;
type Store = import('$lib/server/swiss-foods/store').SwissFoodStore;
type Search = import('$lib/server/swiss-foods/store').StoredSwissSearch;
type SwissFoodRecord = import('$lib/server/swiss-foods/mapping').SwissFoodRecord;

const DAY = 24 * 60 * 60_000;

const nutrients = (calories: number | null = 52) => ({
	calories,
	protein: 0.3,
	carbs: 11.4,
	fat: 0.3,
	fiber: 2.1,
	vitaminC: 4
});

const record = (
	foodId: number,
	name = `Food ${foodId}`,
	dbid = foodId + 1000
): SwissFoodRecord => ({
	foodId,
	dbid,
	name,
	category: 'Früchte',
	generic: true,
	nutrients: nutrients()
});

const hit = (foodId: number, name = `Food ${foodId}`, dbid = foodId + 1000): SwissSearchHit => ({
	foodId,
	dbid,
	name,
	category: 'Früchte',
	generic: true
});

function memoryStore() {
	const searches = new Map<string, Search>();
	const foods = new Map<string, Stored>();
	const store: Store = {
		getSearch: vi.fn(
			async (query: string, lang: string) => searches.get(`${lang}:${query}`) ?? null
		),
		putSearch: vi.fn(async (row: Search) => {
			searches.set(`${row.lang}:${row.query}`, row);
		}),
		getFoods: vi.fn(async (ids: number[]) =>
			[...foods.values()].filter((row) => ids.includes(row.foodId))
		),
		putFood: vi.fn(async (row: Stored) => {
			foods.set(`${row.lang}:${row.foodId}`, row);
		})
	};
	return { store, searches, foods };
}

let clock = 0;
let users = 0;
const nextUser = () => `user-${++users}`;

function setup(version: string | (() => Promise<string>) = 'V 7.1') {
	const client = {
		listFoods: vi.fn(async (): Promise<SwissSearchHit[]> => [
			hit(1, 'Apfel, roh'),
			hit(2, 'Apfelmus')
		]),
		foodDetail: vi.fn(async (dbid: number): Promise<SwissFoodRecord | null> =>
			record(dbid - 1000, dbid === 1001 ? 'Apfel, roh' : 'Apfelmus', dbid)
		),
		dbVersion: vi.fn(typeof version === 'string' ? async () => version : version),
		dbidForFood: vi.fn(async (foodId: number): Promise<number | null> => foodId + 1000)
	};
	const memory = memoryStore();
	const service = createSwissFoodService({ client, store: memory.store, now: () => clock });
	return { client, service, ...memory, userId: nextUser() };
}

const apiCalls = (client: ReturnType<typeof setup>['client']) =>
	client.listFoods.mock.calls.length + client.foodDetail.mock.calls.length;

beforeEach(() => {
	for (const fn of Object.values(h)) fn.mockReset();
	clock = Date.UTC(2026, 11, 8);
});

describe('the cache rule', () => {
	test('a new query asks the API once; the same query is then answered from the cache', async () => {
		const { client, service, userId, searches, foods } = setup();
		const first = await service.search('  APFEL ', 'de', { userId });
		expect(first.unavailable).toBe(false);
		expect(first.foods.map((food) => food.name)).toEqual(['Apfel, roh', 'Apfelmus']);
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		expect(client.listFoods).toHaveBeenCalledWith('apfel', 'de');
		expect(client.foodDetail).toHaveBeenCalledTimes(2);
		expect(searches.get('de:apfel')).toMatchObject({ dbVersion: 'V 7.1' });
		expect(foods.get('de:1')).toMatchObject({ name: 'Apfel, roh', dbVersion: 'V 7.1' });

		const second = await service.search('apfel', 'de', { userId });
		expect(second.foods).toEqual(first.foods);
		expect(apiCalls(client)).toBe(3);
		expect(client.dbVersion).toHaveBeenCalledTimes(1);
	});

	test('an empty answer is cached too', async () => {
		const { client, service, userId, searches } = setup();
		client.listFoods.mockResolvedValue([]);
		expect(await service.search('zzz', 'de', { userId })).toEqual({
			foods: [],
			unavailable: false
		});
		expect(await service.search('zzz', 'de', { userId })).toEqual({
			foods: [],
			unavailable: false
		});
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		expect(searches.get('de:zzz')?.results).toEqual([]);
	});

	test('a new database version renews the cache, checked at most once a day', async () => {
		const versions = ['V 7.1', 'V 7.2'];
		const { client, service, userId } = setup(async () => versions[0]!);
		await service.search('apfel', 'de', { userId });
		versions.shift();
		clock += DAY - 1;
		await service.search('apfel', 'de', { userId });
		expect(client.dbVersion).toHaveBeenCalledTimes(1);
		expect(client.listFoods).toHaveBeenCalledTimes(1);

		clock += 1;
		const renewed = await service.search('apfel', 'de', { userId });
		expect(client.dbVersion).toHaveBeenCalledTimes(2);
		expect(client.listFoods).toHaveBeenCalledTimes(2);
		expect(client.foodDetail).toHaveBeenCalledTimes(4);
		expect(renewed.foods[0]!.dbVersion).toBe('V 7.2');
	});

	test('an entry expires after 30 days even without a new version', async () => {
		const { client, service, userId } = setup();
		await service.search('apfel', 'de', { userId });
		clock += SWISS_CACHE_TTL_MS - 1;
		await service.search('apfel', 'de', { userId });
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		clock += 1;
		await service.search('apfel', 'de', { userId });
		expect(client.listFoods).toHaveBeenCalledTimes(2);
	});

	test('a failed refresh serves the stale entry', async () => {
		const { client, service, userId } = setup();
		const fresh = await service.search('apfel', 'de', { userId });
		clock += SWISS_CACHE_TTL_MS;
		client.listFoods.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		client.foodDetail.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		const stale = await service.search('apfel', 'de', { userId });
		expect(stale.foods).toEqual(fresh.foods);
		expect(stale.unavailable).toBe(true);
	});

	test('an outage without a cached entry degrades to no results, flagged unavailable', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		expect(await service.search('apfel', 'de', { userId })).toEqual({
			foods: [],
			unavailable: true
		});
	});

	test('a record the API cannot load is left out and the result is flagged', async () => {
		const { client, service, userId } = setup();
		client.foodDetail.mockImplementation(async (dbid: number) => {
			if (dbid === 1002) throw new SwissFoodDatabaseError('unavailable');
			return record(1, 'Apfel, roh');
		});
		const result = await service.search('apfel', 'de', { userId });
		expect(result.foods.map((food) => food.foodId)).toEqual([1]);
		expect(result.unavailable).toBe(true);
	});

	test('a record that no longer exists is dropped without flagging an outage', async () => {
		const { client, service, userId } = setup();
		client.foodDetail.mockImplementation(async (dbid: number) =>
			dbid === 1002 ? null : record(1, 'Apfel, roh')
		);
		expect(await service.search('apfel', 'de', { userId })).toMatchObject({
			foods: [{ foodId: 1 }],
			unavailable: false
		});
	});

	test('an unexpected error is not swallowed', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockRejectedValue(new Error('bug'));
		await expect(service.search('apfel', 'de', { userId })).rejects.toThrow('bug');
		const other = setup();
		other.client.foodDetail.mockRejectedValue(new Error('bug'));
		await expect(other.service.search('apfel', 'de', { userId: other.userId })).rejects.toThrow(
			'bug'
		);
	});

	test('the same query asked twice at once costs one request', async () => {
		const { client, service, userId } = setup();
		await Promise.all([
			service.search('apfel', 'de', { userId }),
			service.search('Apfel', 'de', { userId })
		]);
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		expect(client.foodDetail).toHaveBeenCalledTimes(2);
	});

	test('a record cached in the other language is reused with this language name', async () => {
		const { client, service, userId, foods } = setup();
		await service.search('apfel', 'de', { userId });
		client.listFoods.mockResolvedValue([hit(1, 'Apple, raw'), hit(2, 'Apple sauce')]);
		const english = await service.search('apple', 'en', { userId });
		expect(client.foodDetail).toHaveBeenCalledTimes(2);
		expect(english.foods.map((food) => [food.name, food.lang])).toEqual([
			['Apple, raw', 'en'],
			['Apple sauce', 'en']
		]);
		expect(foods.get('en:1')).toMatchObject({ name: 'Apple, raw', nutrients: nutrients() });
	});

	test('a version check that fails leaves the cache fresh by age and is retried within the hour', async () => {
		let up = false;
		const { client, service, userId } = setup(async () => {
			if (!up) throw new SwissFoodDatabaseError('unavailable');
			return 'V 7.1';
		});
		await service.search('apfel', 'de', { userId });
		await service.search('apfel', 'de', { userId });
		expect(client.dbVersion).toHaveBeenCalledTimes(1);
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		up = true;
		clock += 60 * 60_000;
		await service.search('apfel', 'de', { userId });
		expect(client.dbVersion).toHaveBeenCalledTimes(2);
		const broken = setup(async () => {
			throw new Error('bug');
		});
		await expect(broken.service.search('apfel', 'de', { userId })).rejects.toThrow('bug');
	});
});

describe('limits', () => {
	test('one user can cause 60 lookups an hour; the cache still answers after that', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockResolvedValue([]);
		for (let i = 0; i < 60; i++) {
			expect((await service.hits(`query ${i}`, 'de', { userId })).unavailable).toBe(false);
		}
		expect(await service.hits('one more', 'de', { userId })).toEqual({
			hits: [],
			unavailable: true
		});
		expect(client.listFoods).toHaveBeenCalledTimes(60);
		expect((await service.hits('query 1', 'de', { userId })).unavailable).toBe(false);
		expect((await service.hits('one more', 'de', { userId: nextUser() })).unavailable).toBe(false);
	});

	test('queries shorter than two characters never reach the API', async () => {
		const { client, service, userId } = setup();
		expect(await service.search(' a ', 'de', { userId })).toEqual({
			foods: [],
			unavailable: false
		});
		expect(client.listFoods).not.toHaveBeenCalled();
		expect(client.dbVersion).not.toHaveBeenCalled();
	});

	test('a search loads at most `limit` records, 10 by default and 20 at most', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockResolvedValue(Array.from({ length: 30 }, (_, i) => hit(i + 1)));
		client.foodDetail.mockImplementation(async (dbid: number) => record(dbid - 1000));
		expect((await service.search('food', 'de', { userId })).foods).toHaveLength(10);
		expect((await service.search('food', 'de', { userId, limit: 50 })).foods).toHaveLength(20);
		expect((await service.search('food', 'de', { userId, limit: 0 })).foods).toHaveLength(1);
		expect(client.foodDetail).toHaveBeenCalledTimes(20);
	});

	test('records without the five core values are not offered', async () => {
		const { client, service, userId } = setup();
		client.foodDetail.mockImplementation(async (dbid: number) => ({
			...record(dbid - 1000),
			nutrients: nutrients(dbid === 1001 ? null : 52)
		}));
		expect((await service.search('apfel', 'de', { userId })).foods.map((f) => f.foodId)).toEqual([
			2
		]);
	});

	test('records not loaded within the budget are left for later and cached when they arrive', async () => {
		const { client, service, userId, foods } = setup();
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		client.foodDetail.mockImplementation(async (dbid: number) => {
			if (dbid === 1002) await gate;
			return record(dbid - 1000);
		});
		const result = await service.search('apfel', 'de', { userId, budgetMs: 20 });
		expect(result.foods.map((food) => food.foodId)).toEqual([1]);
		expect(result.unavailable).toBe(true);
		expect(h.addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { waiting: 1 } }));
		release();
		await vi.waitFor(() => expect(foods.has('de:2')).toBe(true));
		expect(h.captureException).not.toHaveBeenCalled();
	});

	test('a late failure after the budget is reported instead of left unhandled', async () => {
		const { client, service, userId } = setup();
		let fail: (error: Error) => void = () => {};
		const gate = new Promise<never>((_, reject) => {
			fail = reject;
		});
		client.foodDetail.mockImplementation(async (dbid: number) => {
			if (dbid === 1002) return gate;
			return record(dbid - 1000);
		});
		await service.search('apfel', 'de', { userId, budgetMs: 20 });
		const bug = new Error('late bug');
		fail(bug);
		await vi.waitFor(() =>
			expect(h.captureException).toHaveBeenCalledWith(bug, { tags: { job: 'swiss-foods' } })
		);
	});
});

describe('get', () => {
	test('answers from the cache, else loads the current record of the food', async () => {
		const { client, service, userId } = setup();
		const loaded = await service.get(1, 'de', { userId });
		expect(client.dbidForFood).toHaveBeenCalledWith(1);
		expect(client.foodDetail).toHaveBeenCalledWith(1001, 'de');
		expect(loaded).toMatchObject({ foodId: 1, name: 'Apfel, roh', lang: 'de' });
		expect(await service.get(1, 'de', { userId })).toEqual(loaded);
		expect(client.foodDetail).toHaveBeenCalledTimes(1);

		await service.get(1, 'en', { userId });
		expect(client.dbidForFood).toHaveBeenCalledTimes(1);
		expect(client.foodDetail).toHaveBeenLastCalledWith(1001, 'en');
	});

	test('null when the database does not know the food', async () => {
		const { client, service, userId } = setup();
		client.dbidForFood.mockResolvedValue(null);
		expect(await service.get(5, 'de', { userId })).toBeNull();
		client.dbidForFood.mockResolvedValue(1009);
		client.foodDetail.mockResolvedValue(null);
		expect(await service.get(5, 'de', { userId })).toBeNull();
		client.foodDetail.mockResolvedValue(record(6));
		expect(await service.get(5, 'de', { userId })).toBeNull();
	});

	test('an outage serves a stale or other-language copy, else says unavailable', async () => {
		const { client, service, userId } = setup();
		await service.get(1, 'de', { userId });
		clock += SWISS_CACHE_TTL_MS;
		client.foodDetail.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		expect(await service.get(1, 'de', { userId })).toMatchObject({ foodId: 1, lang: 'de' });
		expect(await service.get(1, 'en', { userId })).toMatchObject({ foodId: 1, lang: 'de' });
		await expect(service.get(2, 'de', { userId })).rejects.toMatchObject({
			reason: 'unavailable'
		});
	});
});

describe('helpers', () => {
	test('swissLang follows the app language and isSwissSourceName knows both names', () => {
		expect(swissLang('de-CH')).toBe('de');
		expect(swissLang(' DE')).toBe('de');
		expect(swissLang('en')).toBe('en');
		expect(swissLang('fr')).toBe('en');
		expect(swissLang(null)).toBe('en');
		expect(isSwissSourceName(' Schweizer Nährwertdatenbank, BLV ')).toBe(true);
		expect(isSwissSourceName('Swiss Food Composition Database, FSVO')).toBe(true);
		expect(isSwissSourceName('Migros')).toBe(false);
		expect(isSwissSourceName(null)).toBe(false);
	});

	test('toSwissFoodProduct is per 100 g with the attribution in the record language', () => {
		const product = toSwissFoodProduct({
			...record(290, 'Hühnerei, ganz, roh'),
			lang: 'de',
			dbVersion: 'V 7.1',
			fetchedAt: new Date()
		});
		expect(product).toMatchObject({
			id: '290',
			name: 'Hühnerei, ganz, roh',
			brand: 'Schweizer Nährwertdatenbank, BLV',
			category: 'Früchte',
			generic: true,
			language: 'de',
			servingSize: 100,
			servingUnit: 'g',
			calories: 52,
			vitaminC: 4,
			iron: null,
			sourceName: 'Schweizer Nährwertdatenbank, BLV',
			sourceUrl: 'https://naehrwertdaten.ch'
		});
		const english = toSwissFoodProduct({
			...record(1),
			nutrients: {},
			lang: 'en',
			dbVersion: null,
			fetchedAt: new Date()
		});
		expect(english).toMatchObject({
			brand: 'Swiss Food Composition Database, FSVO',
			calories: 0,
			fiber: 0
		});
	});
});
