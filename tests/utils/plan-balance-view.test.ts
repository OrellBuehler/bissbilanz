import { describe, expect, test } from 'vitest';
import type { PlanFood, PlannedMeal } from '$lib/meal-plan/types';
import { afterRows, goalRows, groupView, picksAsMeals } from '$lib/utils/plan-balance-view';

const lentils: PlanFood = {
	id: 'f1',
	name: 'Lentils',
	brand: null,
	servingSize: 100,
	servingUnit: 'g',
	labels: []
};

const goals = {
	calorieGoal: 2200,
	proteinGoal: 180,
	carbGoal: 0,
	fatGoal: 70,
	fiberGoal: 40
};

describe('balance rows', () => {
	test('write value and verdict of every kind of group', () => {
		expect(groupView({ group: 'produce', value: 2.1, verdict: 'below' }, 6)).toMatchObject({
			label: 'Vegetables and fruit',
			value: '2.1',
			word: 'too little'
		});
		expect(groupView({ group: 'meat', value: 4, verdict: 'above' }, 6)).toMatchObject({
			value: '4×',
			word: 'too much'
		});
		expect(groupView({ group: 'meat', value: 1, verdict: 'met' }, 6).word).toBe('within the limit');
		expect(groupView({ group: 'fish', value: 1, verdict: 'met' }, 6).word).toBe('met');
		expect(groupView({ group: 'nuts', value: 1, verdict: 'below' }, 6).value).toBe('1 of 6 days');
		expect(groupView({ group: 'nuts', value: 1, verdict: 'met' }, 1).value).toBe('1 of 1 day');
	});

	test('leave out macros without a goal', () => {
		const average = { calories: 1480.4, protein: 76, carbs: 100, fat: 50, fiber: 21 };
		expect(goalRows(average, goals).map((row) => row.key)).toEqual([
			'calories',
			'protein',
			'fat',
			'fiber'
		]);
		expect(goalRows(average, goals)[0]).toMatchObject({ value: 1480, goal: 2200 });
		expect(goalRows(null, goals)).toEqual([]);
		expect(goalRows(average, null)).toEqual([]);
	});
});

describe('after the picks', () => {
	const pick = {
		id: 'p1',
		date: '2026-12-28',
		mealType: 'Lunch',
		foodId: 'f1',
		recipeId: null,
		name: 'Lentils',
		servings: 1,
		cookedServings: null,
		leftoverOfId: null,
		calories: 500,
		rating: null,
		reasons: []
	};
	const added = picksAsMeals([pick], new Map([['food:f1', 30]]));
	const input = {
		meals: [] as PlannedMeal[],
		added,
		date: '2026-12-28',
		foods: [lentils],
		recipes: []
	};

	test('shows the day and the groups that change', () => {
		const rows = afterRows({ ...input, goals });
		expect(rows.slice(0, 2).map((row) => row.value)).toEqual(['500 / 2200', '30 / 180 g']);
		expect(rows.find((row) => row.key === 'legumes')).toMatchObject({ value: '1×', word: 'met' });
	});

	test('shows figures without goals', () => {
		const rows = afterRows({ ...input, goals: null });
		expect(rows.slice(0, 2).map((row) => row.value)).toEqual(['500', '30 g']);
	});

	test('keeps quiet about groups that stay', () => {
		const rows = afterRows({ ...input, meals: added, added: [], goals });
		expect(rows.map((row) => row.key)).toEqual(['calories', 'protein']);
	});
});
