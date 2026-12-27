import { describe, expect, test } from 'vitest';
import fixture from '../fixtures/shared/plan-balance.json';
import { planBalance } from '$lib/meal-plan/balance';
import { emptySlots, fillCandidates, fillDrafts, suggestFill } from '$lib/meal-plan/fill';
import { countsAs, type BalanceTerm } from '$lib/meal-plan/food-match';
import { BALANCE_TERMS } from '$lib/meal-plan/food-groups.generated';
import type { FillCandidate, FillPick, PlannedMeal } from '$lib/meal-plan/types';

const { foods, recipes, ids } = fixture;
const candidates = fixture.candidates.expected as unknown as FillCandidate[];

describe('balance and gap filling (shared fixture)', () => {
	test.each(fixture.groups)('$name counts as $expected', ({ name, labels, expected }) => {
		const groups = (Object.keys(BALANCE_TERMS) as BalanceTerm[]).filter((group) =>
			countsAs({ name, labels }, group)
		);
		expect(groups).toEqual(expected);
	});

	test.each(fixture.balance)('balance: $name', ({ meals, date, expected }) => {
		expect(planBalance({ meals, date, foods, recipes })).toEqual(expected);
	});

	test('candidates from the diary', () => {
		const { today, items, history, expected } = fixture.candidates;
		expect(fillCandidates(today, items, history)).toEqual(expected);
	});

	test.each(fixture.fills)('fill: $name', ({ name: _name, slots, expected, ...input }) => {
		const { meals, date, today, rules, skip } = input;
		expect(emptySlots(meals, date, today, rules.mealTypes)).toEqual(slots);
		const picks = suggestFill({
			...input,
			candidates: input.candidates as unknown as FillCandidate[],
			skip: skip as unknown as Record<string, string[]>,
			foods,
			recipes,
			ids
		});
		expect(picks).toEqual(expected);
	});
});

describe('suggestFill', () => {
	const base = {
		date: '2026-12-28',
		today: '2026-12-28',
		meals: [] as PlannedMeal[],
		candidates,
		foods,
		recipes,
		rules: { mealTypes: ['Lunch', 'Dinner'], onlyRated: false, maxPerWeek: 2, useLeftovers: true },
		calorieGoal: 2000,
		skip: {},
		ids
	};
	const key = (pick: FillPick) => pick.foodId ?? pick.recipeId;

	test.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('keeps its rules with seed %i', (seed) => {
		const picks = suggestFill({ ...base, seed });
		const names = picks.map((pick) => pick.name);
		expect(names).not.toContain('Planted Chicken');
		expect(names).not.toContain('Milchschokolade');
		for (const pick of picks) {
			expect(picks.filter((other) => key(other) === key(pick)).length).toBeLessThanOrEqual(2);
			const cook = picks.find((other) => other.id === pick.leftoverOfId);
			if (cook) expect(cook.date <= pick.date).toBe(true);
		}
		expect(new Set(picks.map((pick) => `${pick.date}|${pick.mealType}`)).size).toBe(picks.length);
	});

	test('is the same for the same seed and different for another', () => {
		const names = (seed: number) => suggestFill({ ...base, seed }).map((pick) => pick.name);
		expect(names(3)).toEqual(names(3));
		expect(new Set([1, 2, 3, 4, 5, 6].map((seed) => names(seed).join())).size).toBeGreaterThan(2);
	});

	test('becomes planned meals for one person', () => {
		const [first, second, third] = fillDrafts(suggestFill({ ...base, seed: 0 }));
		expect(first).toMatchObject({ id: 'n01', foodId: 'f-chili', recipeId: null, people: 1 });
		expect(second).toMatchObject({ recipeId: 'r-salmon', cookedServings: 2, leftoverOfId: null });
		expect(third).toMatchObject({ recipeId: 'r-salmon', leftoverOfId: 'n02', quickName: null });
		expect(first).not.toHaveProperty('calories');
	});
});
