import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '$lib/db';
import { remapLocalId } from '$lib/sync/temp-ids';
import type { DexieFood, DexiePlannedMeal, DexieRecipe } from '$lib/db/types';

const h = vi.hoisted(() => ({
	calls: [] as { method: string; path: string; body?: any }[],
	answers: new Map<string, { status: number; data?: unknown }>(),
	online: true
}));

const respond = (method: string) => async (path: string, opts?: any) => {
	h.calls.push({ method, path, body: opts?.body });
	const answer = h.answers.get(`${method} ${path}`) ?? { status: 503 };
	const ok = answer.status < 300;
	return {
		data: ok ? answer.data : undefined,
		error: ok ? undefined : { error: 'x' },
		response: new Response(null, { status: answer.status })
	};
};

vi.mock('$lib/api/client', () => ({
	api: {
		GET: respond('GET'),
		POST: respond('POST'),
		PATCH: respond('PATCH'),
		PUT: respond('PUT'),
		DELETE: respond('DELETE')
	}
}));

const { mealPlanService, draftOf } = await import('$lib/services/meal-plan-service.svelte');
const { entryService } = await import('$lib/services/entry-service.svelte');

const meal = (id: string, over: Partial<DexiePlannedMeal> = {}): DexiePlannedMeal => ({
	id,
	date: '2026-12-28',
	mealType: 'Lunch',
	foodId: null,
	recipeId: null,
	servings: 1,
	people: 1,
	cookedServings: null,
	leftoverOfId: null,
	quickName: 'Out',
	quickCalories: 500,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null,
	name: 'Out',
	brand: null,
	calories: 500,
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
	createdAt: '2026-12-27T10:00:00.000Z',
	updatedAt: '2026-12-27T10:00:00.000Z',
	...over
});

const queued = () => db.syncQueue.orderBy('id').toArray();

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: false });
	h.calls.length = 0;
	h.answers.clear();
	await Promise.all(db.tables.map((table) => table.clear()));
});

describe('offline writes', () => {
	test('a meal from a recipe shows the recipe per serving at once and is queued', async () => {
		await db.recipes.put({
			id: 'r1',
			name: 'Curry',
			totalServings: 4,
			calories: 2000,
			protein: 80,
			carbs: 100,
			fat: 40,
			fiber: 20,
			rating: 5,
			imageUrl: null
		} as DexieRecipe);

		await mealPlanService.create({
			...draftOf(meal('m1')),
			recipeId: 'r1',
			quickName: null,
			quickCalories: null
		});

		expect(await db.plannedMeals.get('m1')).toMatchObject({
			name: 'Curry',
			calories: 500,
			protein: 20,
			recipeServings: 4,
			rating: 5,
			logged: false
		});
		expect(await queued()).toMatchObject([
			{ method: 'POST', url: '/api/meal-plan', affectedTable: 'plannedMeals', affectedId: 'm1' }
		]);
	});

	test('swapping the source replaces what is shown', async () => {
		await db.plannedMeals.put(meal('m1'));
		await db.foods.put({
			id: 'f1',
			name: 'Skyr',
			brand: 'Emmi',
			calories: 90,
			protein: 15,
			carbs: 5,
			fat: 0,
			fiber: 0,
			servingSize: 150,
			servingUnit: 'g',
			rating: null,
			imageUrl: null
		} as DexieFood);

		await mealPlanService.update('m1', { foodId: 'f1', servings: 2 });

		expect(await db.plannedMeals.get('m1')).toMatchObject({
			foodId: 'f1',
			quickName: null,
			name: 'Skyr',
			brand: 'Emmi',
			calories: 90,
			servingSize: 150,
			servings: 2
		});
		expect((await queued())[0]).toMatchObject({ method: 'PATCH', url: '/api/meal-plan/m1' });
	});

	test('editing only the estimate changes what is shown, a new name keeps it', async () => {
		await db.plannedMeals.put(meal('m1'));

		await mealPlanService.update('m1', { quickCalories: 800, quickProtein: 40 });
		expect(await db.plannedMeals.get('m1')).toMatchObject({ calories: 800, protein: 40 });

		await mealPlanService.update('m1', { quickName: 'Pizza' });
		expect(await db.plannedMeals.get('m1')).toMatchObject({ name: 'Pizza', calories: 800 });
	});

	test('another dish loses the leftover link, the cooked servings and its leftovers', async () => {
		await db.plannedMeals.bulkPut([
			meal('cook', { recipeId: 'r1', quickName: null, cookedServings: 4 }),
			meal('rest', { recipeId: 'r1', quickName: null, leftoverOfId: 'cook' }),
			meal('keyword', { cookedServings: 2 }),
			meal('other', { leftoverOfId: 'keyword' })
		]);

		await mealPlanService.update('cook', { recipeId: 'r1' });
		await mealPlanService.update('keyword', { quickName: 'Takeaway', quickCalories: 700 });
		expect((await db.plannedMeals.get('cook'))?.cookedServings).toBe(4);
		expect((await db.plannedMeals.get('keyword'))?.cookedServings).toBe(2);
		expect((await db.plannedMeals.get('rest'))?.leftoverOfId).toBe('cook');
		expect((await db.plannedMeals.get('other'))?.leftoverOfId).toBe('keyword');

		await mealPlanService.update('cook', { foodId: 'f1' });
		await mealPlanService.update('other', { foodId: 'f1' });
		expect((await db.plannedMeals.get('cook'))?.cookedServings).toBeNull();
		expect((await db.plannedMeals.get('rest'))?.leftoverOfId).toBeNull();
		expect((await db.plannedMeals.get('other'))?.leftoverOfId).toBeNull();
	});

	test('removing a cooked meal frees its leftovers and can be undone', async () => {
		await db.plannedMeals.bulkPut([meal('cook'), meal('rest', { leftoverOfId: 'cook' })]);

		const removed = await mealPlanService.delete('cook');

		expect(removed?.leftoverIds).toEqual(['rest']);
		expect(await db.plannedMeals.get('cook')).toBeUndefined();
		expect((await db.plannedMeals.get('rest'))?.leftoverOfId).toBeNull();

		await mealPlanService.restore(removed!);

		expect(await db.plannedMeals.get('cook')).toBeDefined();
		expect((await db.plannedMeals.get('rest'))?.leftoverOfId).toBe('cook');
		expect((await queued()).map((item) => item.method)).toEqual(['DELETE', 'POST', 'PATCH']);
	});

	test('copying a week fills only the empty slots, the cooking meal first', async () => {
		await db.plannedMeals.bulkPut([
			meal('rest', { date: '2026-12-22', leftoverOfId: 'cook' }),
			meal('cook', { date: '2026-12-23', createdAt: '2026-12-27T11:00:00.000Z' }),
			meal('taken-source', { date: '2026-12-21', mealType: 'Dinner' }),
			meal('taken', { date: '2026-12-28', mealType: 'Dinner' })
		]);

		expect(await mealPlanService.copy('2026-12-21', '2026-12-28')).toBe(2);

		const copied = (await mealPlanService.between('2026-12-28', '2027-01-03')).filter(
			(m) => m.id !== 'taken'
		);
		expect(copied.map((m) => m.date)).toEqual(['2026-12-29', '2026-12-30']);
		const cook = copied.find((m) => m.date === '2026-12-30')!;
		expect(copied[0].leftoverOfId).toBe(cook.id);
		expect((await queued()).map((item) => JSON.parse(item.body).id)).toEqual([
			cook.id,
			copied[0].id
		]);
	});
});

describe('logged', () => {
	test('logging marks the meal and removing the entry opens it again', async () => {
		await db.plannedMeals.put(meal('m1'));

		await entryService.create({
			mealType: 'Lunch',
			servings: 1,
			date: '2026-12-28',
			quickName: 'Out',
			quickCalories: 500,
			plannedMealId: 'm1'
		});

		expect((await db.plannedMeals.get('m1'))?.logged).toBe(true);
		const [entry] = await entryService.entriesOfPlannedMeal('m1');
		expect(entry).toMatchObject({ plannedMealId: 'm1', foodName: 'Out' });

		await entryService.delete(entry.id);

		expect((await db.plannedMeals.get('m1'))?.logged).toBe(false);
	});

	test('a cached entry counts even when the cached meal says otherwise', async () => {
		await db.plannedMeals.put(meal('m1'));
		await db.foodEntries.put({ id: 'e1', date: '2026-12-28', plannedMealId: 'm1' } as never);

		expect(await mealPlanService.between('2026-12-28', '2026-12-28')).toMatchObject([
			{ id: 'm1', logged: true }
		]);
	});
});

describe('refresh', () => {
	test('replaces the meals of the range but keeps unsent writes and other weeks', async () => {
		await db.plannedMeals.bulkPut([
			meal('stale'),
			meal('mine', { name: 'edited here' }),
			meal('elsewhere', { date: '2027-01-10' })
		]);
		await db.syncQueue.add({
			method: 'PATCH',
			url: '/api/meal-plan/mine',
			body: '{}',
			createdAt: 1,
			affectedTable: 'plannedMeals',
			affectedId: 'mine'
		});
		vi.stubGlobal('navigator', { onLine: true });
		h.answers.set('GET /api/meal-plan', {
			status: 200,
			data: { meals: [meal('new'), meal('mine', { name: 'server' })] }
		});

		await mealPlanService.refresh('2026-12-28', '2027-01-03');

		const rows = await db.plannedMeals.toArray();
		expect(rows.map((m) => m.id).sort()).toEqual(['elsewhere', 'mine', 'new']);
		expect(rows.find((m) => m.id === 'mine')?.name).toBe('edited here');

		h.calls.length = 0;
		await mealPlanService.refreshLoaded();
		expect(h.calls).toMatchObject([{ method: 'GET', path: '/api/meal-plan' }]);
	});

	test('a food created offline keeps its planned meals when it gets its server id', async () => {
		await db.plannedMeals.bulkPut([meal('a', { foodId: 'tmp' }), meal('b', { recipeId: 'tmpr' })]);

		await remapLocalId('foods', 'tmp', 'real');
		await remapLocalId('recipes', 'tmpr', 'realr');

		expect((await db.plannedMeals.get('a'))?.foodId).toBe('real');
		expect((await db.plannedMeals.get('b'))?.recipeId).toBe('realr');
	});
});

// Last, as the refused create reloads its day, which the service remembers.
describe('copying online', () => {
	test('a meal the server refuses is not counted as copied', async () => {
		await db.plannedMeals.put(meal('m1', { date: '2026-12-21' }));
		vi.stubGlobal('navigator', { onLine: true });
		h.answers.set('POST /api/meal-plan', { status: 400 });

		expect(await mealPlanService.copy('2026-12-21', '2026-12-28')).toBe(0);
	});
});
