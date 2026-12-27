import { describe, expect, test } from 'vitest';
import type { PlannedMeal, ShoppingItem, ShoppingUse } from '$lib/meal-plan/types';
import { defaultShoppingPeriod } from '$lib/utils/meal-plan-period';
import {
	amountText,
	categoryTitle,
	cookingCaption,
	mealCaption,
	mealKcal,
	mealShortLabel,
	openUseRange,
	planMealTypes,
	shareText,
	storedCookedServings,
	usesCaption,
	weekEyebrow
} from '$lib/utils/meal-plan-view';
import { planDayLabel, rangeText, weekdayDayLabel } from '$lib/utils/ledger-dates';

const meal = (id: string, over: Partial<PlannedMeal> = {}) =>
	({
		id,
		date: '2026-12-28',
		mealType: 'Dinner',
		servings: 1,
		people: 1,
		cookedServings: null,
		leftoverOfId: null,
		quickName: null,
		calories: 500,
		name: 'Curry',
		...over
	}) as PlannedMeal;

const use = (name: string | null, date = '2026-12-28') =>
	({ name, date, mealType: 'Lunch' }) as ShoppingUse;

const item = (over: Partial<ShoppingItem> = {}) =>
	({
		id: 'i',
		name: 'Rice',
		category: 'pantry',
		amount: 700,
		unit: 'g',
		count: null,
		checked: false,
		fromPlan: true,
		uses: [],
		...over
	}) as ShoppingItem;

describe('days and weeks', () => {
	test('labels a day, a range and a week', () => {
		expect(planDayLabel('2026-12-28')).toBe('Mon 28 Dec');
		expect(weekdayDayLabel('2026-12-28')).toBe('Mon 28');
		expect(rangeText('2026-12-28', '2027-01-03')).toEqual({ from: '28 Dec', to: '3 Jan' });
		expect(weekEyebrow({ isoWeek: 53, start: '2026-12-28', end: '2027-01-03' })).toContain('53');
	});

	test('the create sheet opens on the rest of the shown week', () => {
		expect(defaultShoppingPeriod('2026-12-30', '2026-12-28')).toEqual({
			from: '2026-12-30',
			to: '2027-01-03'
		});
		expect(defaultShoppingPeriod('2026-12-27', '2026-12-29')).toEqual({
			from: '2026-12-28',
			to: '2027-01-03'
		});
	});

	test('from the list it runs to Sunday, on a weekend to the next one', () => {
		expect(defaultShoppingPeriod('2026-12-30')).toEqual({ from: '2026-12-30', to: '2027-01-03' });
		expect(defaultShoppingPeriod('2026-12-27')).toEqual({ from: '2026-12-27', to: '2027-01-03' });
	});
});

describe('planned meals', () => {
	test('lists the default slots and whatever else is planned', () => {
		expect(planMealTypes([], null)).toEqual(['Breakfast', 'Lunch', 'Dinner']);
		expect(planMealTypes([meal('a', { mealType: 'Snacks' })], null)).toContain('Snacks');
		expect(mealShortLabel('Lunch')).toBe('Lunch');
		expect(mealShortLabel('Brunch')).toBe('Brunch');
		for (const type of ['Breakfast', 'Dinner', 'Snacks']) {
			expect(mealShortLabel(type)).not.toBe('');
		}
	});

	test('counts only the own servings', () => {
		expect(mealKcal({ calories: 500, servings: 1.5 })).toBe(750);
		expect(mealKcal({ calories: null, servings: 1 })).toBeNull();
	});

	test('a plain meal has no caption', () => {
		const plain = meal('a');
		expect(mealCaption(plain, [plain])).toEqual([]);
	});

	test('a cooked meal and its leftovers say what applies', () => {
		const cook = meal('a', { servings: 2, people: 2, cookedServings: 6 });
		const rest = meal('b', { date: '2026-12-29', leftoverOfId: 'a' });
		expect(mealCaption(cook, [cook, rest])).toHaveLength(4);
		expect(mealCaption(rest, [cook, rest]).join()).toContain('Mon');
		expect(mealCaption(meal('q', { quickName: 'Out' }), [])).toHaveLength(1);
	});

	test('stores cooked servings only above what is eaten', () => {
		const cook = meal('a', { servings: 2 });
		const rest = meal('b', { leftoverOfId: 'a' });
		expect(storedCookedServings([cook, rest], cook, 3)).toBeNull();
		expect(storedCookedServings([cook, rest], cook, 4)).toBe(4);
	});

	test('says who eats a cooked recipe and what is left', () => {
		const row = {
			mealId: 'a',
			name: 'Curry',
			cooked: 3,
			eaten: [{ date: '2026-12-29', mealType: 'Dinner', servings: 2 }]
		} as Parameters<typeof cookingCaption>[0];
		expect(cookingCaption(row, 2)).toBe('Tue Dinner 2');
		expect(cookingCaption(row, 3)).toMatch(/^Tue Dinner 2, 1 /);
		expect(cookingCaption(row, 4)).toMatch(/^Tue Dinner 2, 2 /);
	});
});

describe('shopping texts', () => {
	test('writes amounts', () => {
		expect(amountText({ amount: 700, unit: 'g', count: null })).toBe('700 g');
		expect(amountText({ amount: 1200, unit: 'g', count: null })).toBe('1.2 kg');
		expect(amountText({ amount: null, unit: null, count: 3 })).toBe('3 ×');
	});

	test('captions an item with what needs it, the first three', () => {
		expect(usesCaption(item({ fromPlan: false }))).toBe('added by you');
		expect(usesCaption(item({ uses: [use('Curry'), use('Curry'), use(null)] }))).toBe(
			'Curry, Mon Lunch'
		);
		expect(usesCaption(item({ uses: ['A', 'B', 'C', 'D'].map((name) => use(name)) }))).toBe(
			'A, B, C …'
		);
	});

	test('names departments and order groups', () => {
		expect(categoryTitle('order:every')).toContain('every');
		expect(categoryTitle('nonsense')).toBe(categoryTitle('other'));
	});

	test('shares the open items by department', () => {
		const text = shareText([
			{ category: 'pantry', items: [item(), item({ name: 'Salt', checked: true })] },
			{ category: 'produce', items: [item({ checked: true })] }
		]);
		expect(text).toContain('- Rice, 700 g');
		expect(text).not.toContain('Salt');
		expect(text).not.toContain(categoryTitle('produce'));
	});

	test('spans the days the open items are needed on', () => {
		expect(openUseRange([item()])).toBeNull();
		expect(
			openUseRange([
				item({ uses: [use('A', '2026-12-30'), use('A', '2026-12-28')] }),
				item({ checked: true, uses: [use('B', '2027-01-09')] })
			])
		).toEqual({ from: '2026-12-28', to: '2026-12-30' });
	});
});
