import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';

const ID = '10000000-0000-4000-8000-0000000000b1';
const ITEM = {
	id: ID,
	name: 'Tofu',
	key: 'tofu',
	amount: 400,
	unit: 'g',
	count: null,
	category: 'chilled',
	fromPlan: true,
	uses: [{ date: '2026-12-29', mealType: 'Dinner', name: 'Curry', amount: 400, count: null }],
	checked: false,
	createdAt: new Date('2026-12-27T10:00:00Z'),
	updatedAt: new Date('2026-12-27T10:00:00Z')
};
const PREF = { key: 'name:tofu', name: null, category: null, pantry: true };
const EDITED = { 'X-Client-Edited-At': '2026-12-27T10:00:00.000Z' };

const service = {
	getShoppingList: vi.fn(),
	upsertShoppingItem: vi.fn(),
	updateShoppingItem: vi.fn(),
	deleteShoppingItem: vi.fn(),
	setShoppingPref: vi.fn()
};
let stale = false;
vi.mock('$lib/server/shopping', () => service);
vi.mock('$lib/server/sync/conflict', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/sync/conflict')>()),
	isStaleDelete: async () => stale
}));

const list = await import('../../src/routes/api/shopping/+server');
const items = await import('../../src/routes/api/shopping/items/+server');
const single = await import('../../src/routes/api/shopping/items/[id]/+server');
const prefs = await import('../../src/routes/api/shopping/prefs/+server');

beforeEach(() => {
	stale = false;
	for (const mock of Object.values(service)) mock.mockReset();
});

const withStatus = (status: number, response: Response) => {
	expect(response.status).toBe(status);
	return response;
};
const event = (options: object = {}) =>
	createMockEvent({ user: TEST_USER, params: { id: ID }, body: {}, ...options }) as never;

describe('api/shopping', () => {
	test('needs a sign-in', async () => {
		await expectResponseContract(
			'GET',
			'/api/shopping',
			withStatus(401, await list.GET(event({ user: null })))
		);
		await expectResponseContract(
			'POST',
			'/api/shopping/items',
			withStatus(401, await items.POST(event({ user: null })))
		);
		await expectResponseContract(
			'PUT',
			'/api/shopping/prefs',
			withStatus(401, await prefs.PUT(event({ user: null })))
		);
	});

	test('returns items and preferences', async () => {
		service.getShoppingList.mockResolvedValue({ items: [ITEM], prefs: [PREF] });
		await expectResponseContract('GET', '/api/shopping', withStatus(200, await list.GET(event())));
	});

	test('creates or replaces an item', async () => {
		service.upsertShoppingItem.mockResolvedValueOnce({ success: true, data: ITEM });
		await expectResponseContract(
			'POST',
			'/api/shopping/items',
			withStatus(201, await items.POST(event()))
		);
		service.upsertShoppingItem.mockResolvedValue({ success: true, data: undefined });
		await expectResponseContract(
			'POST',
			'/api/shopping/items',
			withStatus(409, await items.POST(event({ headers: EDITED })))
		);
	});

	test('updates and deletes an item', async () => {
		service.updateShoppingItem.mockResolvedValueOnce({ success: true, data: ITEM });
		await expectResponseContract(
			'PATCH',
			'/api/shopping/items/{id}',
			withStatus(200, await single.PATCH(event()))
		);
		service.updateShoppingItem.mockResolvedValue({ success: true, data: undefined });
		await expectResponseContract(
			'PATCH',
			'/api/shopping/items/{id}',
			withStatus(404, await single.PATCH(event()))
		);

		service.deleteShoppingItem.mockResolvedValueOnce(true);
		await expectResponseContract(
			'DELETE',
			'/api/shopping/items/{id}',
			withStatus(204, await single.DELETE(event()))
		);
		service.deleteShoppingItem.mockResolvedValueOnce(false);
		await expectResponseContract(
			'DELETE',
			'/api/shopping/items/{id}',
			withStatus(404, await single.DELETE(event()))
		);
		stale = true;
		await expectResponseContract(
			'DELETE',
			'/api/shopping/items/{id}',
			withStatus(409, await single.DELETE(event()))
		);
	});

	test('remembers a preference', async () => {
		service.setShoppingPref.mockResolvedValueOnce({ success: true, data: PREF });
		await expectResponseContract(
			'PUT',
			'/api/shopping/prefs',
			withStatus(200, await prefs.PUT(event()))
		);
		service.setShoppingPref.mockResolvedValue({ success: true, data: undefined });
		await expectResponseContract(
			'PUT',
			'/api/shopping/prefs',
			withStatus(409, await prefs.PUT(event({ headers: EDITED })))
		);
	});
});
