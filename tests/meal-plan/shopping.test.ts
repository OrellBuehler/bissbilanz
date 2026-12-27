import { describe, expect, test } from 'vitest';
import fixture from '../fixtures/shared/shopping-list.json';
import { departmentOf, isPantryStaple, orderBrand } from '$lib/meal-plan/food-match';
import {
	cookingRows,
	groupShoppingItems,
	ownShoppingItem,
	parseShoppingText,
	rebuildShoppingList,
	shoppingAmount,
	shoppingNeeds,
	type ShoppingInput
} from '$lib/meal-plan/shopping';
import type { ShoppingItem } from '$lib/meal-plan/types';

type RebuildInput = Parameters<typeof rebuildShoppingList>[0];

describe('shopping list rules (shared fixture)', () => {
	test.each(fixture.departments)('$name $labels is in $department', (c) => {
		expect(departmentOf(c)).toBe(c.department);
		expect(isPantryStaple(c)).toBe(c.staple);
	});

	test.each(fixture.cooking)('cooking rows', ({ input, expected }) => {
		expect(cookingRows(input)).toEqual(expected);
	});

	test.each(fixture.needs)('needs: $name', ({ input, expected }) => {
		expect(shoppingNeeds(input)).toEqual(expected);
	});

	test.each(fixture.rebuilds)('rebuild: $name', ({ input, expected }) => {
		expect(rebuildShoppingList(input as RebuildInput)).toEqual(expected);
	});

	test.each(fixture.groups)('groups', ({ items, expected }) => {
		expect(
			groupShoppingItems(items as ShoppingItem[]).map(({ category, items: ofGroup }) => ({
				category,
				ids: ofGroup.map((item) => item.id)
			}))
		).toEqual(expected);
	});

	test.each(fixture.amounts)('$amount $unit, count $count', ({ expected, ...item }) => {
		expect(shoppingAmount(item as Pick<ShoppingItem, 'amount' | 'unit' | 'count'>)).toEqual(
			expected
		);
	});

	test.each(fixture.parse)('reads "$text"', ({ text, expected }) => {
		expect(parseShoppingText(text)).toEqual(expected);
	});
});

describe('shoppingNeeds', () => {
	const input = fixture.needs[0].input as ShoppingInput;

	test('buys for everything that is eaten even when less was cooked', () => {
		const meals = input.meals.map((meal) =>
			meal.id === 's3' ? { ...meal, cookedServings: 1 } : meal
		);
		const tofu = shoppingNeeds({ ...input, meals }).find((need) => need.key === 'tofu nature');
		expect(tofu?.amount).toBe(300);
	});

	test('a staple planned as a food of its own is bought', () => {
		const paste = input.foods.find((food) => food.id === 'f-paste')!;
		const [need] = shoppingNeeds({
			...input,
			meals: [{ ...input.meals[0], foodId: paste.id, name: paste.name }]
		});
		expect(need).toMatchObject({ staple: false, pantry: false });
	});

	test('a recipe without servings is left out', () => {
		const recipes = input.recipes.map((recipe) => ({ ...recipe, totalServings: 0 }));
		const names = shoppingNeeds({ ...input, recipes }).map((need) => need.name);
		expect(names).not.toContain('Tofu Nature');
	});
});

describe('ownShoppingItem', () => {
	const prefs = [{ key: 'name:zopf', name: null, category: 'order:beck', pantry: null }];

	test('reads the amount and finds the department', () => {
		expect(ownShoppingItem('500 g Kartoffeln', 'x', prefs)).toEqual({
			id: 'x',
			name: 'Kartoffeln',
			key: 'kartoffeln',
			amount: 500,
			unit: 'g',
			count: null,
			category: 'produce',
			fromPlan: false,
			uses: [],
			checked: false
		});
	});

	test('takes a remembered department first', () => {
		expect(ownShoppingItem('2 Zopf', 'x', prefs)?.category).toBe('order:beck');
		expect(ownShoppingItem('   ', 'x', prefs)).toBeNull();
	});

	test('orderBrand reads the brand', () => {
		expect(orderBrand('order:every')).toBe('every');
		expect(orderBrand('produce')).toBeNull();
	});
});
