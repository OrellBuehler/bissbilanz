import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn(),
	rateLimit: vi.fn(),
	noteRateLimited: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: h.captureException,
	captureMessage: h.captureMessage,
	addBreadcrumb: h.addBreadcrumb
}));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: h.rateLimit }));
vi.mock('$lib/server/errors', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/errors')>()),
	noteRateLimited: h.noteRateLimited
}));

const { SWISS_API_BASE, SwissFoodDatabaseError, createSwissFoodClient } =
	await import('$lib/server/swiss-foods/client');
const { RateLimitError } = await import('$lib/server/errors');

const fixture = (name: string) =>
	JSON.parse(readFileSync(join(import.meta.dirname, '../../fixtures/swiss-foods', name), 'utf8'));

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});

let clock = 0;
const setup = (...responses: (Response | Error)[]) => {
	const fetch = vi.fn(async () => {
		const next = responses.shift();
		if (!next) throw new Error('unexpected request');
		if (next instanceof Error) throw next;
		return next;
	});
	return {
		fetch,
		client: createSwissFoodClient({
			fetch: fetch as unknown as typeof globalThis.fetch,
			now: () => clock
		})
	};
};

const url = (fetch: ReturnType<typeof vi.fn>, call = 0) =>
	new URL(String((fetch.mock.calls[call] as unknown[])[0]));

beforeEach(() => {
	for (const fn of Object.values(h)) fn.mockReset();
	clock = 1_000_000;
});

describe('requests', () => {
	test('listFoods asks for every match of the query in the language', async () => {
		const { fetch, client } = setup(json(fixture('foods-ei-de.json')));
		const hits = await client.listFoods('Hühnerei', 'de');
		expect(hits.map((hit) => hit.foodId)).toEqual([1070, 290, 410, 411]);
		const request = url(fetch);
		expect(`${request.origin}${request.pathname}`).toBe(`${SWISS_API_BASE}/foods`);
		expect(Object.fromEntries(request.searchParams)).toEqual({
			search: 'Hühnerei',
			lang: 'de',
			limit: '1000'
		});
		const init = (fetch.mock.calls[0] as unknown[])[1] as RequestInit;
		expect(init.headers).toEqual({
			'User-Agent': 'Bissbilanz/1.0 (https://github.com/OrellBuehler/bissbilanz)',
			Accept: 'application/json'
		});
		expect(init.signal).toBeInstanceOf(AbortSignal);
		expect(h.rateLimit).toHaveBeenCalledWith('swiss-food-api', 2000, 3_600_000);
	});

	test('foodDetail maps the record and a 404 is no record', async () => {
		const { fetch, client } = setup(json(fixture('food-290-de.json')), json({}, 404));
		const egg = await client.foodDetail(351760, 'de');
		expect(egg).toMatchObject({ foodId: 290, dbid: 351760, name: 'Hühnerei, ganz, roh' });
		expect(url(fetch).pathname).toMatch(/\/BLV-api\/food\/351760$/);
		expect(url(fetch).searchParams.get('lang')).toBe('de');
		expect(await client.foodDetail(1, 'en')).toBeNull();
	});

	test('no match is an empty list; a 404 on the search is an outage that cools down, reported once', async () => {
		const { fetch, client } = setup(json([]), json({}, 404), json({}, 404));
		expect(await client.listFoods('zzz', 'de')).toEqual([]);
		for (const wait of [0, 0, 15_000]) {
			clock += wait;
			await expect(client.listFoods('apfel', 'de')).rejects.toMatchObject({
				reason: 'unavailable'
			});
		}
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(h.captureException).toHaveBeenCalledTimes(1);
		expect(h.captureException.mock.calls[0]![0].message).toBe(
			'Swiss Food Composition Database answered 404 to a search'
		);
	});

	test('a list row it cannot read is dropped with a breadcrumb, the rest is kept', async () => {
		const [egg] = fixture('foods-ei-de.json');
		const { client } = setup(json([egg, { ...egg, id: 'x' }, { ...egg, foodName: '  ' }, 'junk']));
		expect((await client.listFoods('ei', 'de')).map((hit) => hit.name)).toEqual([
			'Hühnerei, ganz, festgekocht'
		]);
		expect(h.addBreadcrumb).toHaveBeenCalledWith({
			category: 'swiss-foods',
			level: 'warning',
			message: 'Swiss Food Composition Database list rows dropped',
			data: {
				path: '/foods?search=ei&lang=de&limit=1000',
				dropped: 3,
				issues: ['id: invalid_type', 'foodName: too_small', '(root): invalid_type']
			}
		});
		expect(h.captureMessage).not.toHaveBeenCalled();
	});

	test('dbVersion reads the version text', async () => {
		const { client } = setup(json(fixture('versiondb.json')), json({}, 404));
		expect(await client.dbVersion()).toBe('V 7.1');
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
	});

	test('dbidForFood takes a number or the first of a list', async () => {
		const { fetch, client } = setup(json(351760), json([351761, 2]), json({}, 404));
		expect(await client.dbidForFood(290)).toBe(351760);
		expect(url(fetch).pathname).toMatch(/\/BLV-api\/fooddbid\/290$/);
		expect(await client.dbidForFood(290)).toBe(351761);
		expect(await client.dbidForFood(9)).toBeNull();
	});
});

describe('backing off', () => {
	test('a 5xx is an outage that cools the client down, doubling while it lasts', async () => {
		const { fetch, client } = setup(json({}, 503), json({}, 502), json(fixture('versiondb.json')));
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		expect(fetch).toHaveBeenCalledTimes(1);
		clock += 15_000;
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 29_000;
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		expect(fetch).toHaveBeenCalledTimes(2);
		clock += 1_000;
		expect(await client.dbVersion()).toBe('V 7.1');
		expect(h.addBreadcrumb).toHaveBeenCalledTimes(2);
		expect(h.captureException).not.toHaveBeenCalled();
	});

	test('a 429 honours Retry-After', async () => {
		const { fetch, client } = setup(
			json({}, 429, { 'retry-after': '120' }),
			json(fixture('versiondb.json'))
		);
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 119_000;
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		clock += 1_000;
		expect(await client.dbVersion()).toBe('V 7.1');
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	test('no answer at all cools down too, but a caller abort is passed on as it is', async () => {
		const { client } = setup(new TypeError('fetch failed'));
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		expect(h.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ data: { path: '/versiondb', reason: 'TypeError' } })
		);

		const controller = new AbortController();
		controller.abort();
		const abort = new DOMException('aborted', 'AbortError');
		const aborted = setup(abort);
		await expect(aborted.client.dbVersion(controller.signal)).rejects.toBe(abort);
		const next = setup(json(fixture('versiondb.json')));
		expect(await next.client.dbVersion()).toBe('V 7.1');
	});

	test('a 403 from a firewall cools down too, reported once for the incident', async () => {
		const { fetch, client } = setup(
			json({}, 403),
			json({}, 403),
			json(fixture('versiondb.json')),
			json({}, 403),
			json(fixture('versiondb.json'))
		);
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 14_000;
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		expect(fetch).toHaveBeenCalledTimes(1);
		clock += 1_000;
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 29_000;
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		expect(fetch).toHaveBeenCalledTimes(2);
		clock += 1_000;
		expect(await client.dbVersion()).toBe('V 7.1');
		// The good answer ended the streak: the next refusal starts at 15 s again.
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 15_000;
		expect(await client.dbVersion()).toBe('V 7.1');
		expect(fetch).toHaveBeenCalledTimes(5);
		expect(h.captureException).toHaveBeenCalledTimes(1);
		expect(h.captureException.mock.calls[0]![0].message).toBe(
			'Swiss Food Composition Database answered 403'
		);
	});

	test('a page that is not JSON cools down, doubling while it lasts, until a good answer', async () => {
		const page = () =>
			new Response('<html>Wartungsarbeiten</html>', {
				status: 200,
				headers: { 'content-type': 'text/html' }
			});
		const { fetch, client } = setup(
			page(),
			page(),
			json(fixture('foods-ei-de.json')),
			page(),
			json(fixture('versiondb.json'))
		);
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 15_000;
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 29_000;
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		expect(fetch).toHaveBeenCalledTimes(2);
		clock += 1_000;
		expect(await client.listFoods('ei', 'de')).toHaveLength(4);
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 15_000;
		expect(await client.dbVersion()).toBe('V 7.1');
		expect(fetch).toHaveBeenCalledTimes(5);
		expect(h.captureException).toHaveBeenCalledTimes(1);
	});

	test('an answer in another shape cools down too', async () => {
		const { fetch, client } = setup(
			json({ versiontext: '' }),
			json([{ id: 'x' }]),
			json({ id: 1 }),
			json(fixture('food-290-de.json'))
		);
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		expect(fetch).toHaveBeenCalledTimes(1);
		clock += 15_000;
		await expect(client.listFoods('ei', 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 30_000;
		await expect(client.foodDetail(5, 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 59_000;
		await expect(client.foodDetail(351760, 'de')).rejects.toMatchObject({
			reason: 'unavailable'
		});
		clock += 1_000;
		expect(await client.foodDetail(351760, 'de')).toMatchObject({ foodId: 290 });
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	test('a record that does not exist is an answer, not an outage', async () => {
		const { fetch, client } = setup(
			json({}, 503),
			json({}, 404),
			json({}, 404),
			json({}, 503),
			json(351760)
		);
		await expect(client.foodDetail(1, 'de')).rejects.toMatchObject({ reason: 'unavailable' });
		clock += 15_000;
		expect(await client.foodDetail(1, 'de')).toBeNull();
		expect(await client.dbidForFood(9)).toBeNull();
		await expect(client.dbidForFood(290)).rejects.toMatchObject({ reason: 'unavailable' });
		// The 404s ended the streak: 15 s again, not 30.
		clock += 15_000;
		expect(await client.dbidForFood(290)).toBe(351760);
		expect(fetch).toHaveBeenCalledTimes(5);
		expect(h.captureException).not.toHaveBeenCalled();
	});

	test('switched off, it sends nothing and reports nothing, as in a cooldown that never ends', async () => {
		const fetch = vi.fn();
		const client = createSwissFoodClient({
			fetch: fetch as unknown as typeof globalThis.fetch,
			now: () => clock,
			enabled: false
		});
		await expect(client.listFoods('apfel', 'de')).rejects.toMatchObject({
			reason: 'unavailable'
		});
		await expect(client.foodDetail(351760, 'de')).rejects.toMatchObject({
			reason: 'unavailable'
		});
		clock += 24 * 60 * 60_000;
		await expect(client.dbVersion()).rejects.toMatchObject({ reason: 'unavailable' });
		await expect(client.dbidForFood(290)).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		expect(fetch).not.toHaveBeenCalled();
		expect(h.rateLimit).not.toHaveBeenCalled();
		for (const fn of [h.captureException, h.captureMessage, h.addBreadcrumb]) {
			expect(fn).not.toHaveBeenCalled();
		}
	});

	test('SWISS_FOOD_DATABASE_ENABLED=false switches the default client off', async () => {
		vi.stubEnv('SWISS_FOOD_DATABASE_ENABLED', 'false');
		vi.stubGlobal('fetch', vi.fn());
		vi.resetModules();
		try {
			const fresh = await import('$lib/server/swiss-foods/client');
			const client = fresh.createSwissFoodClient();
			await expect(client.listFoods('apfel', 'de')).rejects.toMatchObject({
				reason: 'unavailable'
			});
			expect(globalThis.fetch).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllEnvs();
			vi.unstubAllGlobals();
		}
	});

	test('the global request budget turns into rate_limited', async () => {
		const limited = new RateLimitError(30);
		h.rateLimit.mockImplementation(() => {
			throw limited;
		});
		const { fetch, client } = setup();
		await expect(client.listFoods('apfel', 'de')).rejects.toMatchObject({
			reason: 'rate_limited'
		});
		expect(h.noteRateLimited).toHaveBeenCalledWith(limited);
		expect(fetch).not.toHaveBeenCalled();
		h.rateLimit.mockImplementation(() => {
			throw new Error('boom');
		});
		await expect(client.listFoods('apfel', 'de')).rejects.toThrow('boom');
	});
});

describe('reporting', () => {
	test('an unexpected status is reported once, not on every request', async () => {
		const { fetch, client } = setup(json({}, 400), json({}, 400), json({}, 403));
		for (let i = 0; i < 3; i++) {
			await expect(client.listFoods('apfel', 'de')).rejects.toMatchObject({
				reason: 'unavailable'
			});
		}
		// A 400 is about the request: it reports but does not stop the others.
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(h.captureException).toHaveBeenCalledTimes(2);
		expect(h.captureException.mock.calls[0]![0].message).toBe(
			'Swiss Food Composition Database answered 400'
		);
	});

	// Every failure below cools down; the waits step past the longest cooldown.
	const afterCooldown = () => {
		clock += 15 * 60_000;
	};

	test('an answer in another shape is reported once per shape', async () => {
		const { client } = setup(
			json([{ id: 'x' }]),
			json([{ id: 'y' }]),
			json({ versiontext: '' }),
			json({ id: 1 })
		);
		await expect(client.listFoods('a', 'de')).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		afterCooldown();
		await expect(client.listFoods('b', 'de')).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		afterCooldown();
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		afterCooldown();
		await expect(client.foodDetail(5, 'de')).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		expect(h.captureMessage).toHaveBeenCalledTimes(3);
		expect(h.captureMessage.mock.calls[0]![1]).toMatchObject({
			level: 'warning',
			tags: { job: 'swiss-foods' }
		});
	});

	test('a body that is not JSON is reported once', async () => {
		const broken = () => new Response('<html>', { status: 200 });
		const { fetch, client } = setup(broken(), broken());
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		afterCooldown();
		await expect(client.dbVersion()).rejects.toBeInstanceOf(SwissFoodDatabaseError);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(h.captureException).toHaveBeenCalledTimes(1);
	});
});

test('the error says which way it failed', () => {
	expect(new SwissFoodDatabaseError('rate_limited').message).toContain('Too many');
	expect(new SwissFoodDatabaseError('unavailable').message).toContain('unavailable');
	expect(new SwissFoodDatabaseError('unavailable').name).toBe('SwissFoodDatabaseError');
});
