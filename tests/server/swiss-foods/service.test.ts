import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SwissSearchHit } from '$lib/server/schema';

const h = vi.hoisted(() => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: h.captureException,
	captureMessage: h.captureMessage,
	addBreadcrumb: h.addBreadcrumb
}));
vi.mock('$lib/server/db', () => ({ getDB: vi.fn() }));

const {
	SWISS_CACHE_TTL_MS,
	SWISS_USER_CALLS_PER_HOUR,
	SwissFoodDatabaseError,
	cleanupSwissFoodSearches,
	createSwissFoodService,
	isSwissSourceName,
	swissLang,
	toSwissFoodProduct
} = await import('$lib/server/swiss-foods');
const { createSwissFoodClient } = await import('$lib/server/swiss-foods/client');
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
		purgeSearches: vi.fn(async (before: Date) => {
			const old = [...searches].filter(([, row]) => row.fetchedAt < before);
			for (const [key] of old) searches.delete(key);
			return old.length;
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

		// A due check runs beside the cached search; the next lookup sees its result.
		clock += 1;
		await service.search('apfel', 'de', { userId });
		expect(client.dbVersion).toHaveBeenCalledTimes(2);
		expect(client.listFoods).toHaveBeenCalledTimes(1);
		const renewed = await service.search('apfel', 'de', { userId });
		expect(client.listFoods).toHaveBeenCalledTimes(2);
		expect(renewed.foods.map((food) => food.dbVersion)).toEqual(['V 7.2', 'V 7.2']);
		expect(client.dbVersion).toHaveBeenCalledTimes(2);
	});

	test('a cache hit never waits for the version check', async () => {
		let answer: (version: string) => void = () => {};
		const { client, service, userId } = setup();
		await service.search('apfel', 'de', { userId });
		clock += DAY;
		client.dbVersion.mockImplementation(
			() =>
				new Promise<string>((resolve) => {
					answer = resolve;
				})
		);
		const served = await service.search('apfel', 'de', { userId });
		expect(served.foods).toHaveLength(2);
		expect(await service.get(1, 'de', { userId })).toMatchObject({ foodId: 1 });
		expect(client.dbVersion).toHaveBeenCalledTimes(2);
		answer('V 7.1');
	});

	test('a version check that fails in the background with a bug is reported', async () => {
		const { client, service, userId } = setup();
		await service.search('apfel', 'de', { userId });
		clock += DAY;
		const bug = new Error('bug');
		client.dbVersion.mockRejectedValue(bug);
		expect((await service.search('apfel', 'de', { userId })).foods).toHaveLength(2);
		await vi.waitFor(() =>
			expect(h.captureException).toHaveBeenCalledWith(bug, { tags: { job: 'swiss-foods' } })
		);
	});

	test('the budget covers the version check and the list too; what arrives later is cached', async () => {
		const { client, service, userId, searches } = setup();
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		client.listFoods.mockImplementation(async () => {
			await gate;
			return [hit(1, 'Apfel, roh')];
		});
		expect(await service.search('apfel', 'de', { userId, budgetMs: 20 })).toEqual({
			foods: [],
			unavailable: true
		});
		expect(client.foodDetail).not.toHaveBeenCalled();
		release();
		await vi.waitFor(() => expect(searches.has('de:apfel')).toBe(true));
		expect((await service.search('apfel', 'de', { userId })).foods).toHaveLength(1);
		expect(client.listFoods).toHaveBeenCalledTimes(1);

		// A version check that does not answer holds a lookup no longer than its budget.
		const slow = setup(() => new Promise<string>(() => {}));
		const result = await slow.service.search('apfel', 'de', { userId, budgetMs: 20 });
		expect(result.foods).toHaveLength(2);
		expect(slow.searches.get('de:apfel')).toMatchObject({ dbVersion: null });
		expect(h.captureException).not.toHaveBeenCalled();
	});

	test('a late list outage after the budget is not reported as a bug', async () => {
		const { client, service, userId } = setup();
		let fail: (error: Error) => void = () => {};
		client.listFoods.mockImplementation(
			() =>
				new Promise<never>((_, reject) => {
					fail = reject;
				})
		);
		await service.search('apfel', 'de', { userId, budgetMs: 20 });
		fail(new SwissFoodDatabaseError('unavailable'));
		const bug = new Error('late bug');
		const other = setup();
		other.client.listFoods.mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 40));
			throw bug;
		});
		await other.service.search('apfel', 'de', { userId: other.userId, budgetMs: 20 });
		await vi.waitFor(() =>
			expect(h.captureException).toHaveBeenCalledWith(bug, { tags: { job: 'swiss-foods' } })
		);
		expect(h.captureException).toHaveBeenCalledTimes(1);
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

	test('a record that no longer exists is dropped without flagging an outage, and not asked again', async () => {
		const { client, service, userId } = setup();
		client.foodDetail.mockImplementation(async (dbid: number) =>
			dbid === 1002 ? null : record(1, 'Apfel, roh')
		);
		expect(await service.search('apfel', 'de', { userId })).toMatchObject({
			foods: [{ foodId: 1 }],
			unavailable: false
		});
		expect(await service.search('apfel', 'de', { userId })).toMatchObject({
			foods: [{ foodId: 1 }],
			unavailable: false
		});
		expect(await service.get(2, 'de', { userId })).toBeNull();
		expect(client.foodDetail).toHaveBeenCalledTimes(2);

		// Until the database version changes, or 30 days later.
		clock += SWISS_CACHE_TTL_MS;
		await service.search('apfel', 'de', { userId });
		expect(client.foodDetail.mock.calls.map((call) => call[0])).toEqual([1001, 1002, 1001, 1002]);
	});

	test('a new database version asks again for a record that was missing', async () => {
		const versions = ['V 7.1', 'V 7.2'];
		const { client, service, userId } = setup(async () => versions[0]!);
		client.foodDetail.mockImplementation(async (dbid: number) =>
			dbid === 1002 ? null : record(1, 'Apfel, roh')
		);
		await service.search('apfel', 'de', { userId });
		versions.shift();
		clock += DAY;
		await service.search('apfel', 'de', { userId });
		await vi.waitFor(() => expect(client.dbVersion).toHaveBeenCalledTimes(2));
		clock += 1;
		await service.search('apfel', 'de', { userId });
		expect(client.foodDetail.mock.calls.map((call) => call[0])).toEqual([1001, 1002, 1001, 1002]);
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
	test('one user can cause 300 API calls an hour; the cache still answers after that', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockResolvedValue([]);
		for (let i = 0; i < SWISS_USER_CALLS_PER_HOUR; i++) {
			expect((await service.hits(`query ${i}`, 'de', { userId })).unavailable).toBe(false);
		}
		expect(await service.hits('one more', 'de', { userId })).toEqual({
			hits: [],
			unavailable: true
		});
		expect(client.listFoods).toHaveBeenCalledTimes(SWISS_USER_CALLS_PER_HOUR);
		expect((await service.hits('query 1', 'de', { userId })).unavailable).toBe(false);
		expect((await service.hits('one more', 'de', { userId: nextUser() })).unavailable).toBe(false);
	});

	test('a new query costs one call plus one per record not cached', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockResolvedValue([]);
		for (let i = 0; i < SWISS_USER_CALLS_PER_HOUR - 2; i++) {
			await service.hits(`query ${i}`, 'de', { userId });
		}
		client.listFoods.mockResolvedValue([hit(1, 'Apfel, roh'), hit(2, 'Apfelmus')]);
		const result = await service.search('apfel', 'de', { userId });
		expect(result).toMatchObject({ foods: [{ foodId: 1 }], unavailable: true });
		expect(client.foodDetail).toHaveBeenCalledTimes(1);

		// The records another lookup is already loading cost nothing.
		const shared = setup();
		const other = nextUser();
		await Promise.all([
			shared.service.search('apfel', 'de', { userId: shared.userId }),
			shared.service.records([hit(1, 'Apfel, roh'), hit(2, 'Apfelmus')], 'de', { userId: other })
		]);
		expect(shared.client.foodDetail).toHaveBeenCalledTimes(2);
	});

	test('a record cached in the other language costs nothing', async () => {
		const { client, service, userId } = setup();
		await service.search('apfel', 'de', { userId });
		client.listFoods.mockResolvedValue([hit(1, 'Apple, raw')]);
		const user = nextUser();
		for (let i = 0; i < SWISS_USER_CALLS_PER_HOUR - 1; i++) {
			await service.hits(`query ${i}`, 'en', { userId: user });
		}
		expect((await service.search('apple', 'en', { userId: user })).foods).toHaveLength(1);
	});

	test.each([' a ', '%%', ' a_ ', '..'])(
		'the query %o has fewer than two letters or numbers and never reaches the API',
		async (query) => {
			const { client, service, userId } = setup();
			expect(await service.search(query, 'de', { userId })).toEqual({
				foods: [],
				unavailable: false
			});
			expect(client.listFoods).not.toHaveBeenCalled();
			expect(client.dbVersion).not.toHaveBeenCalled();
		}
	);

	test('LIKE wildcards never reach the API', async () => {
		const { client, service, userId } = setup();
		await service.search('Ap%fel_', 'de', { userId });
		expect(client.listFoods).toHaveBeenCalledWith('apfel', 'de');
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

	test('null for a record without the five core values, cached or loaded', async () => {
		const { client, service, userId } = setup();
		client.foodDetail.mockResolvedValue({ ...record(1), nutrients: nutrients(null) });
		expect(await service.get(1, 'de', { userId })).toBeNull();
		expect(await service.get(1, 'de', { userId })).toBeNull();
		expect(client.foodDetail).toHaveBeenCalledTimes(1);
	});

	test('each call it makes counts against the user', async () => {
		const { client, service, userId } = setup();
		client.listFoods.mockResolvedValue([]);
		for (let i = 0; i < SWISS_USER_CALLS_PER_HOUR - 1; i++) {
			await service.hits(`query ${i}`, 'de', { userId });
		}
		await expect(service.get(1, 'de', { userId })).rejects.toMatchObject({
			reason: 'rate_limited'
		});
		expect(client.dbidForFood).toHaveBeenCalledTimes(1);
		expect(client.foodDetail).not.toHaveBeenCalled();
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

	test('an outage serves a stale copy in the language asked for, else the other one as it is', async () => {
		const { client, service, userId, foods } = setup();
		await service.get(1, 'en', { userId });
		await service.get(1, 'de', { userId });
		clock += SWISS_CACHE_TTL_MS;
		client.foodDetail.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		expect(await service.get(1, 'de', { userId })).toMatchObject({ foodId: 1, lang: 'de' });
		expect(await service.get(1, 'en', { userId })).toMatchObject({ foodId: 1, lang: 'en' });
		foods.delete('en:1');
		expect(await service.get(1, 'en', { userId })).toMatchObject({ foodId: 1, lang: 'de' });
		await expect(service.get(2, 'de', { userId })).rejects.toMatchObject({
			reason: 'unavailable'
		});
	});
});

describe('switched off', () => {
	function switchedOff() {
		const fetch = vi.fn();
		const memory = memoryStore();
		const client = createSwissFoodClient({
			fetch: fetch as unknown as typeof globalThis.fetch,
			now: () => clock,
			enabled: false
		});
		const service = createSwissFoodService({ client, store: memory.store, now: () => clock });
		return { fetch, service, ...memory, userId: nextUser() };
	}

	const cache = (memory: ReturnType<typeof switchedOff>, fetchedAt: Date) => {
		memory.searches.set('de:apfel', {
			query: 'apfel',
			lang: 'de',
			results: [hit(1, 'Apfel, roh')],
			dbVersion: 'V 7.1',
			fetchedAt
		});
		memory.foods.set('de:1', {
			...record(1, 'Apfel, roh'),
			lang: 'de',
			dbVersion: 'V 7.1',
			fetchedAt
		});
	};

	const backgroundWork = () => new Promise((resolve) => setTimeout(resolve, 0));

	test('nothing cached: no request at all, no results, flagged unavailable, nothing reported', async () => {
		const { fetch, service, userId } = switchedOff();
		expect(await service.search('apfel', 'de', { userId })).toEqual({
			foods: [],
			unavailable: true
		});
		expect(await service.hits('apfel', 'de', { userId })).toEqual({ hits: [], unavailable: true });
		await expect(service.get(1, 'de', { userId })).rejects.toMatchObject({
			reason: 'unavailable'
		});
		await backgroundWork();
		expect(fetch).not.toHaveBeenCalled();
		expect(h.captureException).not.toHaveBeenCalled();
		expect(h.captureMessage).not.toHaveBeenCalled();
	});

	test('the cache still answers: a stale entry is served and flagged, as during an outage', async () => {
		const memory = switchedOff();
		const { fetch, service, userId } = memory;
		cache(memory, new Date(clock - SWISS_CACHE_TTL_MS));
		const stale = await service.search('apfel', 'de', { userId });
		expect(stale.foods.map((food) => food.name)).toEqual(['Apfel, roh']);
		expect(stale.unavailable).toBe(true);
		expect(await service.get(1, 'de', { userId })).toMatchObject({ foodId: 1, lang: 'de' });

		cache(memory, new Date(clock));
		expect(await service.search('apfel', 'de', { userId })).toMatchObject({
			foods: [{ foodId: 1 }],
			unavailable: false
		});
		await backgroundWork();
		expect(fetch).not.toHaveBeenCalled();
		expect(h.captureException).not.toHaveBeenCalled();
	});
});

describe('cleanupSwissFoodSearches', () => {
	test('deletes the searches older than 30 days', async () => {
		const { store, searches } = memoryStore();
		const row = (query: string, age: number): Search => ({
			query,
			lang: 'de',
			results: [],
			dbVersion: 'V 7.1',
			fetchedAt: new Date(Date.now() - age)
		});
		await store.putSearch(row('old', SWISS_CACHE_TTL_MS + 60_000));
		await store.putSearch(row('new', DAY));
		expect(await cleanupSwissFoodSearches(store)).toBe(1);
		expect([...searches.keys()]).toEqual(['de:new']);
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
