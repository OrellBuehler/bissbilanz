import { afterEach, describe, expect, test } from 'vitest';
import * as runtime from '$lib/paraglide/runtime';
import {
	fitAdd,
	fitCandidates,
	fitCaption,
	fitSuggestions,
	type HistoryEntry
} from '$lib/components/entries/log-food/suggestions';
import { entryRequest, type LogFoodItem } from '$lib/components/entries/log-food/items';
import type { BudgetSuggestion } from '$lib/utils/budget-suggestions';

const item = (key: string, overrides: Partial<LogFoodItem> = {}): LogFoodItem => {
	const [kind, id] = key.split(':') as [LogFoodItem['kind'], string];
	return {
		key,
		kind,
		id,
		name: id,
		brand: null,
		calories: 100,
		protein: 10,
		carbs: 10,
		fat: 2,
		fiber: 1,
		servingSize: 100,
		servingUnit: 'g',
		...overrides
	};
};

let nextId = 0;
const logged = (key: string, servings: number, date: string, createdAt: string | null = null) => {
	const [kind, id] = key.split(':');
	return {
		id: `entry-${nextId++}`,
		foodId: kind === 'food' ? id : null,
		recipeId: kind === 'recipe' ? id : null,
		servings,
		date,
		createdAt
	} satisfies HistoryEntry;
};

describe('Log food suggestion candidates', () => {
	test('the usual amount and the count come from the diary, newest first', () => {
		const history = [
			logged('food:skyr', 1, '2026-06-01', '2026-06-01T08:00:00Z'),
			logged('food:skyr', 1.5, '2026-06-03', '2026-06-03T08:00:00Z'),
			logged('food:skyr', 1, '2026-06-05', '2026-06-05T07:00:00Z'),
			logged('food:skyr', 1.5, '2026-06-05', '2026-06-05T19:00:00Z'),
			logged('recipe:chili', 2, '2026-06-04')
		];

		const candidates = fitCandidates(
			'2026-06-10',
			[item('food:skyr'), item('recipe:chili')],
			history
		);

		// 1 and 1.5 were each logged twice; 1.5 was the latest.
		expect(candidates).toEqual([
			{
				key: 'food:skyr',
				perServing: { calories: 100, protein: 10, carbs: 10, fat: 2, fiber: 1 },
				usualServings: 1.5,
				logCount: 4
			},
			{
				key: 'recipe:chili',
				perServing: { calories: 100, protein: 10, carbs: 10, fat: 2, fiber: 1 },
				usualServings: 2,
				logCount: 1
			}
		]);
	});

	test('without history the recents amount stands in, else one serving', () => {
		const candidates = fitCandidates(
			'2026-06-10',
			[item('food:recent', { lastServings: 2.5 }), item('food:favorite')],
			[]
		);

		expect(candidates.map((c) => [c.key, c.usualServings, c.logCount])).toEqual([
			['food:recent', 2.5, 0],
			['food:favorite', 1, 0]
		]);
	});

	test('online hits, unknown nutrition and repeats are left out; missing macros count as zero', () => {
		const candidates = fitCandidates(
			'2026-06-10',
			[
				item('catalog:c1', { calories: null }),
				item('off:123', { calories: 50 }),
				item('food:unknown', { calories: null }),
				item('food:bare', { protein: null, carbs: null, fat: null, fiber: null }),
				item('food:bare', { calories: 999 })
			],
			[
				logged('food:bare', 1, '2026-06-01'),
				{ ...logged('food:x', 1, '2026-06-01'), foodId: null },
				logged('food:bare', 2, '2026-03-12'),
				logged('food:bare', 2, '2026-03-12')
			]
		);

		expect(candidates).toEqual([
			{
				key: 'food:bare',
				perServing: { calories: 100, protein: 0, carbs: 0, fat: 0, fiber: 0 },
				usualServings: 1,
				logCount: 1
			}
		]);
	});

	test('a timestamp that does not parse counts as unknown', () => {
		const candidates = fitCandidates(
			'2026-06-10',
			[item('food:skyr')],
			[
				logged('food:skyr', 2, '2026-06-05', 'not a time'),
				logged('food:skyr', 1, '2026-06-05', '2026-06-05T08:00:00Z')
			]
		);

		expect(candidates[0].usualServings).toBe(1);
	});
});

describe('Fits what is left add', () => {
	test('"+" logs the proposed amount of that food into the meal and day it is given', () => {
		const fit = {
			item: item('food:skyr', { lastServings: 1 }),
			suggestion: {
				key: 'food:skyr',
				servings: 1.5,
				calories: 147,
				protein: 24,
				carbs: 9,
				fat: 0.3,
				fiber: 0,
				helps: 'protein' as const
			}
		};
		const add = fitAdd(fit);

		expect(add.item.key).toBe('fits:food:skyr');
		expect(add.item.lastServings).toBe(1.5);
		expect(
			entryRequest(add.item, { mealType: 'Dinner', date: '2026-06-10', servings: add.servings })
		).toEqual({
			foodId: 'skyr',
			mealType: 'Dinner',
			servings: 1.5,
			date: '2026-06-10',
			eatenAt: undefined
		});
	});

	test('a recipe is logged as a recipe', () => {
		const add = fitAdd({
			item: item('recipe:chili'),
			suggestion: {
				key: 'recipe:chili',
				servings: 0.75,
				calories: 300,
				protein: 20,
				carbs: 30,
				fat: 10,
				fiber: 5,
				helps: null
			}
		});

		expect(
			entryRequest(add.item, {
				mealType: 'Lunch',
				date: '2026-06-10',
				servings: add.servings,
				eatenAt: '2026-06-10T11:30:00.000Z'
			})
		).toEqual({
			recipeId: 'chili',
			mealType: 'Lunch',
			servings: 0.75,
			date: '2026-06-10',
			eatenAt: '2026-06-10T11:30:00.000Z'
		});
	});
});

describe('Fits what is left', () => {
	const goals = { calorieGoal: 2000, proteinGoal: 150, carbGoal: 250, fatGoal: 70, fiberGoal: 30 };
	// One entry standing for what the day holds: kcal, protein, carbs, fat, fiber.
	const dayEntry = (key: string | null, mealType: string, macros: number[]) => {
		const [calories, protein, carbs, fat, fiber] = macros;
		return {
			...(key
				? logged(key, 1, '2026-06-10')
				: { ...logged('food:quick', 1, '2026-06-10'), foodId: null }),
			mealType,
			calories,
			protein,
			carbs,
			fat,
			fiber
		};
	};
	const items = [
		item('food:skyr', { calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0 }),
		item('food:pasta', { calories: 360, protein: 12, carbs: 72, fat: 1.5, fiber: 3 }),
		item('recipe:chili', { calories: 450, protein: 35, carbs: 40, fat: 14, fiber: 9 })
	];
	const base = {
		date: '2026-06-10',
		today: '2026-06-10',
		goals,
		activityCalories: null,
		preferences: null,
		mealType: 'Lunch',
		items,
		history: [logged('food:skyr', 1.5, '2026-06-09')]
	};

	test('ranks the day’s candidates and hands back the rows they belong to', () => {
		const suggestions = fitSuggestions({
			...base,
			dayEntries: [
				dayEntry('food:pasta', 'Breakfast', [1000, 30, 150, 30, 10]),
				dayEntry(null, 'Lunch', [500, 30, 50, 20, 5])
			]
		});

		// 500 kcal left and protein furthest behind: the chili closes most of it.
		expect(suggestions.map((s) => [s.item.key, s.suggestion.servings, s.suggestion.helps])).toEqual(
			[
				['recipe:chili', 1, 'protein'],
				['food:skyr', 1.5, 'protein'],
				['food:pasta', 1, 'protein']
			]
		);
		expect(suggestions[1].item).toBe(items[0]);
	});

	test('what this meal already has today is not suggested again', () => {
		const suggestions = fitSuggestions({
			...base,
			dayEntries: [dayEntry('recipe:chili', 'lunch', [1500, 60, 200, 50, 15])]
		});

		expect(suggestions.map((s) => s.item.key)).toEqual(['food:skyr', 'food:pasta']);
	});

	test('activity switched on in the preferences raises the budget', () => {
		const dayEntries = [dayEntry(null, 'Breakfast', [1950, 100, 200, 60, 20])];
		const off = fitSuggestions({ ...base, activityCalories: 400, dayEntries });
		const on = fitSuggestions({
			...base,
			activityCalories: 400,
			preferences: { activityGoalAdjustment: true, activityCreditPercent: 50 },
			dayEntries
		});

		expect(off).toEqual([]);
		// 2000 + 400 × 50 % leaves 250 kcal: the chili fits at half its usual serving.
		expect(on.map((s) => [s.item.key, s.suggestion.servings])).toEqual([
			['recipe:chili', 0.5],
			['food:skyr', 1.5],
			['food:pasta', 0.5]
		]);
	});

	test('another day, or no goals, suggests nothing', () => {
		expect(fitSuggestions({ ...base, date: '2026-06-09', dayEntries: [] })).toEqual([]);
		expect(fitSuggestions({ ...base, goals: null, dayEntries: [] })).toEqual([]);
	});
});

describe('Fits what is left caption', () => {
	afterEach(() => runtime.overwriteGetLocale(() => 'en'));

	const suggestion = (helps: BudgetSuggestion['helps']): BudgetSuggestion => ({
		key: 'food:skyr',
		servings: 1.5,
		calories: 147,
		protein: 24,
		carbs: 9,
		fat: 0.3,
		fiber: 4.5,
		helps
	});

	test('names the proposed amount and the gap it closes most', () => {
		const skyr = item('food:skyr');

		expect(fitCaption({ item: skyr, suggestion: suggestion('protein') })).toBe(
			'150 g · +24 g protein'
		);
		expect(fitCaption({ item: skyr, suggestion: suggestion('fiber') })).toBe(
			'150 g · +4.5 g fiber'
		);
		expect(fitCaption({ item: skyr, suggestion: suggestion('carbs') })).toBe('150 g · +9 g carbs');
		expect(fitCaption({ item: skyr, suggestion: suggestion('fat') })).toBe('150 g · +0.3 g fat');
	});

	test('a serving without a size is a count, and no gap means the amount alone', () => {
		const chili = item('recipe:chili', { servingSize: null, servingUnit: null });

		expect(fitCaption({ item: chili, suggestion: suggestion(null) })).toBe('1.5 ×');
	});

	test('German', () => {
		runtime.overwriteGetLocale(() => 'de');

		expect(fitCaption({ item: item('food:skyr'), suggestion: suggestion('carbs') })).toBe(
			'150 g · +9 g Kohlenhydrate'
		);
	});
});
