import { describe, expect, test } from 'vitest';
import { mealLabel } from '../../src/lib/utils/meal-label';
import { nutrientName } from '../../src/lib/nutrients-i18n';
import { NUTRIENT_BY_KEY } from '../../src/lib/nutrients';
import {
	amountLabel,
	foodItem,
	recipeItem,
	servingCaption
} from '../../src/lib/components/entries/log-food/items';
import type { DexieFood, DexieRecipe } from '../../src/lib/db/types';

describe('mealLabel', () => {
	test('shows the default meals in the app language and custom meals as named', () => {
		expect(mealLabel('Breakfast')).toBe('Breakfast');
		expect(mealLabel('Lunch')).toBe('Lunch');
		expect(mealLabel('Dinner')).toBe('Dinner');
		expect(mealLabel('Snacks')).toBe('Snacks');
		expect(mealLabel('Pre-workout')).toBe('Pre-workout');
	});
});

describe('nutrientName', () => {
	test('drops the unit the catalogue label carries for forms', () => {
		const def = NUTRIENT_BY_KEY.get('saturatedFat')!;
		expect(nutrientName(def)).not.toMatch(/\((g|mg|µg)\)$/);
		expect(nutrientName(def).length).toBeGreaterThan(0);
	});
});

describe('Log food items', () => {
	const food = {
		id: 'f1',
		name: 'Greek yogurt',
		brand: 'Alpenhof',
		servingSize: 150,
		servingUnit: 'g',
		calories: 146,
		protein: 13.5,
		carbs: 6,
		fat: 7.5,
		fiber: 0
	} as DexieFood;

	test('a food row carries its per-serving values and the last amount', () => {
		const item = foodItem(food, 1.5);
		expect(item).toMatchObject({ key: 'food:f1', kind: 'food', calories: 146, lastServings: 1.5 });
		expect(servingCaption(item)).toBe('Alpenhof · 150 g');
		expect(amountLabel(item, 1.5)).toBe('225 g');
	});

	test('a recipe row shows one serving of the whole-recipe totals', () => {
		const recipe = {
			id: 'r1',
			name: 'Chicken rice bowl',
			totalServings: 2,
			cookedWeight: 600,
			calories: 1122,
			protein: 90,
			carbs: 128,
			fat: 26,
			fiber: null
		} as unknown as DexieRecipe;
		const item = recipeItem(recipe);
		expect(item).toMatchObject({
			key: 'recipe:r1',
			calories: 561,
			protein: 45,
			fiber: null,
			servingSize: 300,
			servingUnit: 'g'
		});
		expect(servingCaption(item)).toBe('300 g');
	});

	test('a serving without a size is counted, not weighed', () => {
		const recipe = {
			id: 'r2',
			name: 'Soup',
			totalServings: 0,
			cookedWeight: null,
			calories: null,
			protein: null,
			carbs: null,
			fat: null,
			fiber: null
		} as unknown as DexieRecipe;
		const item = recipeItem(recipe);
		expect(item.calories).toBeNull();
		expect(amountLabel(item, 1.5)).toBe('1.5 ×');
		expect(servingCaption(item)).toBe('');
	});
});
