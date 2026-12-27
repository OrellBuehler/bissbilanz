import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DexiePlannedMeal } from '$lib/db/types';

const h = vi.hoisted(() => ({
	create: vi.fn(),
	delete: vi.fn(),
	entriesOfPlannedMeal: vi.fn(),
	openLogFood: vi.fn(),
	info: vi.fn()
}));

vi.mock('$lib/services/entry-service.svelte', () => ({
	entryService: {
		create: h.create,
		delete: h.delete,
		entriesOfPlannedMeal: h.entriesOfPlannedMeal
	}
}));
vi.mock('$lib/stores/log-food.svelte', () => ({ openLogFood: h.openLogFood }));
vi.mock('svelte-sonner', () => ({ toast: { info: h.info } }));

const { logPlannedMeal } = await import('$lib/components/meal-plan/log-planned');

const meal = (over: Partial<DexiePlannedMeal> = {}) =>
	({
		id: 'm1',
		date: '2026-12-28',
		mealType: 'Lunch',
		foodId: 'f1',
		recipeId: null,
		quickName: null,
		quickCalories: null,
		servings: 2,
		name: 'Yoghurt',
		...over
	}) as DexiePlannedMeal;

beforeEach(() => {
	vi.clearAllMocks();
	h.create.mockResolvedValue({ status: 'ok' });
});

describe('logPlannedMeal', () => {
	test('logs the meal and undoes it', async () => {
		h.entriesOfPlannedMeal.mockResolvedValue([{ id: 'e1' }]);

		await logPlannedMeal(meal());

		expect(h.create).toHaveBeenCalledWith(
			expect.objectContaining({ foodId: 'f1', servings: 2, plannedMealId: 'm1' })
		);
		await h.info.mock.calls[0][1].action.onClick();
		expect(h.delete).toHaveBeenCalledWith('e1');
	});

	test('says nothing when logging fails', async () => {
		h.create.mockResolvedValue({ status: 'error' });

		await logPlannedMeal(meal());

		expect(h.info).not.toHaveBeenCalled();
	});

	test('a keyword opens quick entry', async () => {
		await logPlannedMeal(meal({ foodId: null, quickName: 'Out' }));

		expect(h.create).not.toHaveBeenCalled();
		expect(h.openLogFood).toHaveBeenCalledWith(
			expect.objectContaining({ quick: true, quickName: 'Out', plannedMealId: 'm1' })
		);
	});
});
