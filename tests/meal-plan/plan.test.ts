import { describe, expect, test } from 'vitest';
import fixture from '../fixtures/shared/meal-plan.json';
import {
	copyWeek,
	eatenServings,
	isoWeek,
	leftoverRest,
	openLeftovers,
	openPlannedMeals,
	plannedCalories,
	plannedEntry,
	planWeek,
	weekStart
} from '$lib/meal-plan/plan';

describe('meal plan rules (shared fixture)', () => {
	test.each(fixture.calendar)('$date is in week $isoWeek', ({ date, ...expected }) => {
		expect(weekStart(date)).toBe(expected.weekStart);
		expect(isoWeek(date)).toBe(expected.isoWeek);
	});

	test.each(fixture.weeks)('week: $name', ({ meals, date, expected }) => {
		expect(planWeek(meals, date)).toEqual(expected);
	});

	test.each(fixture.leftovers)('leftovers on $date', ({ meals, date, expected }) => {
		expect(openLeftovers(meals, date)).toEqual(expected);
	});

	test.each(fixture.copies)('copy: $name', ({ meals, from, to, ids, expected }) => {
		expect(copyWeek(meals, from, to, ids)).toEqual(expected);
	});

	test.each(fixture.open)('open on $date with $loggedMealIds logged', (c) => {
		const open = openPlannedMeals(c.meals, c.date, c.loggedMealIds);
		expect(open.map((meal) => meal.id)).toEqual(c.expected.ids);
		expect(plannedCalories(open)).toBe(c.expected.calories);
	});

	test.each(fixture.entries)('entry of $meal.id', ({ meal, expected }) => {
		expect(plannedEntry(meal)).toEqual(expected);
	});
});

describe('leftovers of one dish', () => {
	const cook = fixture.leftovers[0].meals[0];

	test('counts everyone who eats of it', () => {
		expect(eatenServings(fixture.leftovers[0].meals, cook)).toBe(3);
		expect(leftoverRest(fixture.leftovers[0].meals, cook)).toBe(1);
	});

	test('nothing is left without a cooked amount, of leftovers, or when more is eaten', () => {
		expect(leftoverRest([cook], { ...cook, cookedServings: null })).toBe(0);
		expect(leftoverRest([cook], { ...cook, leftoverOfId: 'x' })).toBe(0);
		expect(leftoverRest([{ ...cook, servings: 9 }], { ...cook, cookedServings: 4 })).toBe(0);
	});
});
