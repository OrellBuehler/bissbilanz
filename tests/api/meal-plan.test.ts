import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ZodError } from 'zod';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';

const ID = '10000000-0000-4000-8000-0000000000a1';
const MEAL = {
	id: ID,
	date: '2026-12-29',
	mealType: 'Dinner',
	foodId: null,
	recipeId: null,
	servings: 1,
	people: 2,
	cookedServings: null,
	leftoverOfId: null,
	quickName: 'Fondue',
	quickCalories: 900,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null,
	name: 'Fondue',
	brand: null,
	calories: 900,
	protein: null,
	carbs: null,
	fat: null,
	fiber: null,
	servingSize: null,
	servingUnit: null,
	recipeServings: null,
	imageUrl: null,
	rating: null,
	logged: false,
	createdAt: new Date('2026-12-27T10:00:00Z'),
	updatedAt: new Date('2026-12-27T10:00:00Z')
};
const EDITED = { 'X-Client-Edited-At': '2026-12-27T10:00:00.000Z' };

const invalid = new ZodError([
	{ code: 'custom', path: ['foodId'], message: 'Exactly one source', input: {} } as never
]);

const service = {
	listPlannedMeals: vi.fn(),
	upsertPlannedMeal: vi.fn(),
	updatePlannedMeal: vi.fn(),
	deletePlannedMeal: vi.fn()
};
let stale = false;
vi.mock('$lib/server/meal-plan', () => service);
vi.mock('$lib/server/sync/conflict', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/sync/conflict')>()),
	isStaleDelete: async () => stale
}));

const list = await import('../../src/routes/api/meal-plan/+server');
const single = await import('../../src/routes/api/meal-plan/[id]/+server');

beforeEach(() => {
	stale = false;
	for (const mock of Object.values(service)) mock.mockReset();
});

const withStatus = (status: number, response: Response) => {
	expect(response.status).toBe(status);
	return response;
};

describe('api/meal-plan', () => {
	test('needs a sign-in', async () => {
		await expectResponseContract(
			'GET',
			'/api/meal-plan',
			withStatus(401, await list.GET(createMockEvent({ user: null }) as never))
		);
		await expectResponseContract(
			'POST',
			'/api/meal-plan',
			withStatus(401, await list.POST(createMockEvent({ user: null, body: {} }) as never))
		);
	});

	test('returns the planned meals of a range', async () => {
		service.listPlannedMeals.mockResolvedValue([MEAL]);
		const response = await list.GET(
			createMockEvent({
				user: TEST_USER,
				searchParams: { from: '2026-12-28', to: '2027-01-03' }
			}) as never
		);
		await expectResponseContract('GET', '/api/meal-plan', withStatus(200, response));
		expect(service.listPlannedMeals).toHaveBeenCalledWith(TEST_USER.id, '2026-12-28', '2027-01-03');
	});

	test.each([
		{},
		{ from: '2026-12-28' },
		{ from: '2027-01-03', to: '2026-12-28' },
		{ from: '2026-01-01', to: '2027-12-31' },
		{ from: 'today', to: '2027-12-31' }
	])('refuses the range %o', async (searchParams) => {
		const response = await list.GET(
			createMockEvent({ user: TEST_USER, searchParams: searchParams as never }) as never
		);
		// The body is ZodError#format()'s tree, which the shared error schema cannot describe.
		expect(response.status).toBe(400);
	});

	test('creates, reports an invalid body and a newer server row', async () => {
		const post = (headers: Record<string, string> = {}) =>
			list.POST(createMockEvent({ user: TEST_USER, body: {}, headers }) as never);
		service.upsertPlannedMeal.mockResolvedValueOnce({ success: true, data: MEAL });
		await expectResponseContract('POST', '/api/meal-plan', withStatus(201, await post()));
		service.upsertPlannedMeal.mockResolvedValueOnce({ success: false, error: invalid });
		expect((await post()).status).toBe(400);
		service.upsertPlannedMeal.mockResolvedValue({ success: true, data: null });
		await expectResponseContract('POST', '/api/meal-plan', withStatus(404, await post()));
		await expectResponseContract('POST', '/api/meal-plan', withStatus(409, await post(EDITED)));
	});

	test('updates', async () => {
		const patch = (headers: Record<string, string> = {}) =>
			single.PATCH(
				createMockEvent({ user: TEST_USER, params: { id: ID }, body: {}, headers }) as never
			);
		service.updatePlannedMeal.mockResolvedValueOnce({ success: true, data: MEAL });
		await expectResponseContract('PATCH', '/api/meal-plan/{id}', withStatus(200, await patch()));
		service.updatePlannedMeal.mockResolvedValue({ success: true, data: null });
		await expectResponseContract('PATCH', '/api/meal-plan/{id}', withStatus(404, await patch()));
		await expectResponseContract(
			'PATCH',
			'/api/meal-plan/{id}',
			withStatus(409, await patch(EDITED))
		);
	});

	test('deletes', async () => {
		const remove = () =>
			single.DELETE(createMockEvent({ user: TEST_USER, params: { id: ID } }) as never);
		service.deletePlannedMeal.mockResolvedValueOnce(true);
		await expectResponseContract('DELETE', '/api/meal-plan/{id}', withStatus(204, await remove()));
		service.deletePlannedMeal.mockResolvedValueOnce(false);
		await expectResponseContract('DELETE', '/api/meal-plan/{id}', withStatus(404, await remove()));
		stale = true;
		await expectResponseContract('DELETE', '/api/meal-plan/{id}', withStatus(409, await remove()));
	});
});
