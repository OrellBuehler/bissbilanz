import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_FOOD, TEST_USER } from '../helpers/fixtures';

const h = vi.hoisted(() => ({
	search: vi.fn(),
	get: vi.fn(),
	adopt: vi.fn(),
	rateLimit: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('$lib/server/swiss-foods', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/swiss-foods')>()),
	swissFoodService: { search: h.search, get: h.get }
}));
vi.mock('$lib/server/swiss-foods/adopt', () => ({ adoptSwissFood: h.adopt }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: h.rateLimit }));
vi.mock('$lib/server/db', () => ({ getDB: vi.fn() }));
vi.mock('@sentry/sveltekit', async (importOriginal) => ({
	...(await importOriginal<typeof import('@sentry/sveltekit')>()),
	addBreadcrumb: h.addBreadcrumb
}));

const { GET: SEARCH } = await import('../../src/routes/api/swiss-foods/search/+server');
const { GET } = await import('../../src/routes/api/swiss-foods/[id]/+server');
const { POST } = await import('../../src/routes/api/swiss-foods/[id]/save/+server');
const { SwissFoodDatabaseError } = await import('$lib/server/swiss-foods');
const { RateLimitError } = await import('$lib/server/errors');

const EGG = {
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
		vitaminA: 112,
		vitaminB12: 1.31,
		vitaminC: 0,
		iron: null
	},
	dbVersion: 'V 7.1',
	fetchedAt: new Date('2026-12-08T00:00:00Z')
};

const GERMAN_USER = { ...TEST_USER, locale: 'de' };

const search = (searchParams: Record<string, string>, user: typeof TEST_USER | null = TEST_USER) =>
	SEARCH(createMockEvent({ user, searchParams }));
const food = (id: string, searchParams: Record<string, string> = {}, user = TEST_USER) =>
	GET(createMockEvent({ user, params: { id }, searchParams }));
const save = (id: string, searchParams: Record<string, string> = {}, user = TEST_USER) =>
	POST(createMockEvent({ user, params: { id }, searchParams, method: 'POST' }));

beforeEach(() => {
	for (const fn of Object.values(h)) fn.mockReset();
	h.search.mockResolvedValue({ foods: [EGG], unavailable: false });
	h.get.mockResolvedValue(EGG);
});

describe('GET /api/swiss-foods/search', () => {
	test('answers per-100 g products with the attribution, in the user language', async () => {
		const response = await search({ q: 'Hühnerei' }, GERMAN_USER);
		await expectResponseContract('GET', '/api/swiss-foods/search', response);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.unavailable).toBe(false);
		expect(body.results[0]).toMatchObject({
			id: '290',
			name: 'Hühnerei, ganz, roh',
			brand: 'Schweizer Nährwertdatenbank, BLV',
			servingSize: 100,
			servingUnit: 'g',
			calories: 140,
			vitaminB12: 1.31,
			vitaminC: 0,
			iron: null,
			sourceName: 'Schweizer Nährwertdatenbank, BLV',
			sourceUrl: 'https://naehrwertdaten.ch'
		});
		expect(h.search).toHaveBeenCalledWith('Hühnerei', 'de', {
			userId: TEST_USER.id,
			limit: undefined,
			budgetMs: 7000
		});
		expect(h.rateLimit).toHaveBeenCalledWith(`swiss-search:${TEST_USER.id}`, 30, 60_000);
	});

	test('takes an explicit language and limit', async () => {
		await search({ q: 'egg', lang: 'en', limit: '5' }, GERMAN_USER);
		expect(h.search).toHaveBeenCalledWith('egg', 'en', expect.objectContaining({ limit: 5 }));
	});

	test('an outage is a 200 with what there is, flagged unavailable', async () => {
		h.search.mockResolvedValue({ foods: [], unavailable: true });
		const response = await search({ q: 'apfel' });
		await expectResponseContract('GET', '/api/swiss-foods/search', response);
		expect(await response.json()).toEqual({ results: [], unavailable: true });
	});

	test.each([
		[{}, 'missing query'],
		[{ q: 'x'.repeat(201) }, 'long query'],
		[{ q: 'apfel', lang: 'fr' }, 'unknown language'],
		[{ q: 'apfel', limit: '50' }, 'large limit'],
		[{ q: 'apfel', limit: '0' }, 'zero limit']
	] as [Record<string, string>, string][])('rejects %j (%s) with 400', async (params) => {
		const response = await search(params);
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Validation failed');
		expect(h.search).not.toHaveBeenCalled();
	});

	test('needs a signed-in user and is rate limited', async () => {
		const anonymous = await search({ q: 'apfel' }, null);
		await expectResponseContract('GET', '/api/swiss-foods/search', anonymous);
		expect(anonymous.status).toBe(401);

		h.rateLimit.mockImplementation(() => {
			throw new RateLimitError(12);
		});
		const limited = await search({ q: 'apfel' });
		await expectResponseContract('GET', '/api/swiss-foods/search', limited);
		expect(limited.status).toBe(429);
		expect(limited.headers.get('Retry-After')).toBe('12');
	});
});

describe('GET /api/swiss-foods/{id}', () => {
	test('answers one product', async () => {
		const response = await food('290', { lang: 'de' });
		await expectResponseContract('GET', '/api/swiss-foods/{id}', response);
		expect(response.status).toBe(200);
		expect((await response.json()).product).toMatchObject({ id: '290', calories: 140 });
		expect(h.get).toHaveBeenCalledWith(290, 'de', { userId: TEST_USER.id });
	});

	test('defaults to the user language', async () => {
		await food('290', {}, GERMAN_USER);
		expect(h.get).toHaveBeenCalledWith(290, 'de', { userId: TEST_USER.id });
		await food('290');
		expect(h.get).toHaveBeenLastCalledWith(290, 'en', { userId: TEST_USER.id });
	});

	test.each([['abc'], ['-1'], ['1234567890'], ['1.5']])(
		'rejects the id %s with 400',
		async (id) => {
			const response = await food(id);
			expect(response.status).toBe(400);
			expect((await response.json()).error).toBe('Validation failed');
		}
	);

	test('rejects an unknown language with 400', async () => {
		const response = await food('290', { lang: 'it' });
		expect(response.status).toBe(400);
		expect(h.get).not.toHaveBeenCalled();
	});

	test('404 for a food the database does not have', async () => {
		h.get.mockResolvedValue(null);
		const response = await food('7');
		await expectResponseContract('GET', '/api/swiss-foods/{id}', response);
		expect(response.status).toBe(404);
	});

	test('503 with Retry-After when the database is down and nothing is cached', async () => {
		h.get.mockRejectedValue(new SwissFoodDatabaseError('unavailable'));
		const response = await food('290');
		await expectResponseContract('GET', '/api/swiss-foods/{id}', response);
		expect(response.status).toBe(503);
		expect(response.headers.get('Retry-After')).toBe('60');
		expect((await response.json()).code).toBe('swiss_unavailable');
		expect(h.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ category: 'swiss-foods', data: { reason: 'unavailable' } })
		);
	});

	test('429 when the lookups the cache could not answer ran out', async () => {
		h.get.mockRejectedValue(new SwissFoodDatabaseError('rate_limited'));
		const response = await food('290');
		await expectResponseContract('GET', '/api/swiss-foods/{id}', response);
		expect(response.status).toBe(429);
		expect((await response.json()).code).toBe('rate_limited');
	});

	test('401 without a user and 500 for an unexpected error', async () => {
		const anonymous = await GET(createMockEvent({ user: null, params: { id: '290' } }));
		await expectResponseContract('GET', '/api/swiss-foods/{id}', anonymous);
		expect(anonymous.status).toBe(401);
		h.get.mockRejectedValue(new Error('bug'));
		expect((await food('290')).status).toBe(500);
	});
});

describe('POST /api/swiss-foods/{id}/save', () => {
	test('creates the food (201)', async () => {
		h.adopt.mockResolvedValue({ success: true, data: { food: TEST_FOOD, created: true } });
		const response = await save('290');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', response);
		expect(response.status).toBe(201);
		expect((await response.json()).food.id).toBe(TEST_FOOD.id);
		expect(h.adopt).toHaveBeenCalledWith(TEST_USER.id, EGG);
	});

	test('returns the copy the user already has (200)', async () => {
		h.adopt.mockResolvedValue({ success: true, data: { food: TEST_FOOD, created: false } });
		const response = await save('290');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', response);
		expect(response.status).toBe(200);
	});

	test('400, 404, 503 and a refused create', async () => {
		const invalid = await save('x');
		expect(invalid.status).toBe(400);

		h.get.mockResolvedValueOnce(null);
		const missing = await save('7');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', missing);
		expect(missing.status).toBe(404);

		h.get.mockRejectedValueOnce(new SwissFoodDatabaseError('unavailable'));
		const down = await save('290');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', down);
		expect(down.status).toBe(503);

		h.get.mockRejectedValueOnce(new SwissFoodDatabaseError('rate_limited'));
		const limited = await save('290');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', limited);
		expect(limited.status).toBe(429);

		const { ApiError } = await import('$lib/server/errors');
		h.adopt.mockResolvedValue({ success: false, error: new ApiError(400, 'Invalid food') });
		const refused = await save('290');
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', refused);
		expect(refused.status).toBe(400);

		const anonymous = await POST(
			createMockEvent({ user: null, params: { id: '290' }, method: 'POST' })
		);
		await expectResponseContract('POST', '/api/swiss-foods/{id}/save', anonymous);
		expect(anonymous.status).toBe(401);
	});
});
