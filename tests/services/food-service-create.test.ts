import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../../src/lib/db/index';

vi.mock('$lib/api/client', () => ({
	api: {
		POST: async (_path: string, opts: { body: Record<string, unknown> }) => ({
			data: { food: { ...opts.body, id: 'server-food', userId: 'u', isFavorite: false } },
			response: new Response(null, { status: 201 })
		})
	}
}));

vi.mock('$lib/stores/offline-queue', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/stores/offline-queue')>()),
	enqueue: vi.fn()
}));

const { foodService } = await import('../../src/lib/services/food-service.svelte');

beforeEach(async () => {
	await db.foods.clear();
});

describe('foodService.create', () => {
	test('keeps one row: the server’s, not the optimistic one beside it', async () => {
		await foodService.create({
			name: 'Quark',
			servingSize: 100,
			servingUnit: 'g',
			calories: 67,
			protein: 12,
			carbs: 4,
			fat: 0.2,
			fiber: 0
		} as never);
		const rows = await db.foods.toArray();
		expect(rows.map((row) => row.id)).toEqual(['server-food']);
		expect(rows[0].name).toBe('Quark');
	});
});
