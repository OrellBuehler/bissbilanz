import { beforeEach, describe, expect, test, vi } from 'vitest';
import { buildRecap } from '$lib/recap/build';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;
const getRecap = vi.fn();
const listRecaps = vi.fn();
const updateRecapShare = vi.fn();

vi.mock('$lib/server/recaps', () => ({ getRecap, listRecaps, updateRecapShare }));

const list = await import('../../src/routes/api/recaps/+server');
const single = await import('../../src/routes/api/recaps/[year]/+server');

const params = { year: '2026' };

beforeEach(() => {
	vi.clearAllMocks();
	listRecaps.mockResolvedValue([{ year: 2026, preview: false }]);
	getRecap.mockResolvedValue({
		year: 2026,
		preview: false,
		finalized: true,
		recap,
		shareItems: null
	});
	updateRecapShare.mockImplementation(async (_user, _year, items) => items);
});

describe('GET /api/recaps', () => {
	test('401 without a user', async () => {
		const response = await list.GET(createMockEvent({ user: null }));
		await expectResponseContract('GET', '/api/recaps', response);
		expect(response.status).toBe(401);
	});

	test('lists the years', async () => {
		const response = await list.GET(createMockEvent({ user: TEST_USER }));
		await expectResponseContract('GET', '/api/recaps', response);
		expect(await response.json()).toEqual({ recaps: [{ year: 2026, preview: false }] });
	});
});

describe('GET /api/recaps/{year}', () => {
	test('401 without a user', async () => {
		const response = await single.GET(createMockEvent({ user: null, params }));
		await expectResponseContract('GET', '/api/recaps/{year}', response);
		expect(response.status).toBe(401);
	});

	test('returns the review unchanged', async () => {
		const response = await single.GET(createMockEvent({ user: TEST_USER, params }));
		await expectResponseContract('GET', '/api/recaps/{year}', response);
		expect((await response.json()).recap).toEqual(JSON.parse(JSON.stringify(recap)));
	});

	test('404 while it is locked', async () => {
		getRecap.mockResolvedValue(null);
		const response = await single.GET(createMockEvent({ user: TEST_USER, params }));
		await expectResponseContract('GET', '/api/recaps/{year}', response);
		expect(response.status).toBe(404);
	});

	test('400 for a year that is not a number', async () => {
		const response = await single.GET(
			createMockEvent({ user: TEST_USER, params: { year: 'last' } })
		);
		expect(response.status).toBe(400);
	});
});

describe('PATCH /api/recaps/{year}', () => {
	const patch = (body: Record<string, unknown>, user: typeof TEST_USER | null = TEST_USER) =>
		single.PATCH(createMockEvent({ user, params, method: 'PATCH', body }));

	test('401 without a user', async () => {
		const response = await patch({ shareItems: [] }, null);
		await expectResponseContract('PATCH', '/api/recaps/{year}', response);
		expect(response.status).toBe(401);
	});

	test('stores the choice without repeats', async () => {
		const response = await patch({ shareItems: ['days', 'sleep', 'days'] });
		await expectResponseContract('PATCH', '/api/recaps/{year}', response);
		expect(await response.json()).toEqual({ shareItems: ['days', 'sleep'] });
		expect(updateRecapShare).toHaveBeenCalledWith(TEST_USER.id, 2026, ['days', 'sleep']);
	});

	test('keeps an empty choice', async () => {
		const response = await patch({ shareItems: [] });
		expect(await response.json()).toEqual({ shareItems: [] });
	});

	test('400 for an unknown line', async () => {
		const response = await patch({ shareItems: ['password'] });
		expect(response.status).toBe(400);
	});

	test('404 without a stored review', async () => {
		updateRecapShare.mockResolvedValue(null);
		const response = await patch({ shareItems: ['days'] });
		await expectResponseContract('PATCH', '/api/recaps/{year}', response);
		expect(response.status).toBe(404);
	});
});
