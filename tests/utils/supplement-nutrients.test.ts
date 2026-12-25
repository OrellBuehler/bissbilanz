import { describe, expect, test } from 'vitest';
import { NUTRIENT_BY_KEY } from '$lib/nutrients';
import {
	isSameIngredient,
	statesNutrition,
	supplementNutrientKey,
	supplementNutrients
} from '$lib/utils/supplement-nutrients';

describe('supplementNutrientKey', () => {
	test.each([
		['Omega3', 'omega3'],
		['Omega-3', 'omega3'],
		['Omega 3 Fettsäuren', 'omega3'],
		['EPA + DHA', 'omega3'],
		['Magnesium (as citrate)', 'magnesium'],
		['Zink', 'zinc'],
		['Vitamin D3', 'vitaminD'],
		['vitamin d 3', 'vitaminD'],
		['Vitamin K2 (MK-7)', 'vitaminK'],
		['Vitamin K2 MK-7', 'vitaminK'],
		['Vitamin B-12', 'vitaminB12'],
		['Folsäure', 'vitaminB9'],
		['  JOD ', 'iodine']
	])('%s is %s', (name, key) => {
		expect(supplementNutrientKey(name)).toBe(key);
		expect(NUTRIENT_BY_KEY.has(key)).toBe(true);
	});

	test.each(['Magnesiumcitrat', 'Fischöl', 'Vitamine', 'Vitamin B Komplex', 'L-Taurin', 'ZMA', ''])(
		'%s names no single nutrient',
		(name) => expect(supplementNutrientKey(name)).toBeNull()
	);
});

describe('supplementNutrients', () => {
	test.each([
		['Omega-3', '600 mg', { omega3: 0.6 }],
		['Omega-3', '2 capsules (600 mg)', { omega3: 0.6 }],
		['Magnesium', '450.0 mg', { magnesium: 450 }],
		['Magnesium', '0,4 g', { magnesium: 400 }],
		['Magnesium', '0.125 g', { magnesium: 125 }],
		['Jod', '150 mcg', { iodine: 150 }],
		['Jod', '150 µg', { iodine: 150 }],
		['Jod', '150 μg', { iodine: 150 }],
		['Selen', '0.055 mg', { selenium: 55 }],
		['Vitamin D3', '1000 IU', { vitaminD: 25 }],
		['Vitamin D3', "5'600 I.E.", { vitaminD: 140 }],
		['Vitamin D3', '25 µg (1000 IE)', { vitaminD: 25 }],
		['Vitamin D3', '5000 IU, sunflower oil', { vitaminD: 125 }],
		['Vitamin A', '3000 IU', { vitaminA: 900 }]
	])('%s, %s', (name, dose, expected) => {
		expect(supplementNutrients(name, dose)).toEqual(expected);
	});

	test.each([
		['Omega3', '2.0 capsules'],
		['Omega3', '10 ml'],
		['Omega3', null],
		['Omega3', ''],
		['Omega3', '0 mg'],
		['Omega3', '2 x 500 mg'],
		['Omega3', '1000 mg fish oil, 300 mg EPA/DHA'],
		['Vitamin D3', '1,000 IU'],
		['Vitamin D3', '1.000 IE'],
		['Vitamin E', '400 IU'],
		['Zink', '30 mgx'],
		['Ashwagandha', '600 mg']
	])('%s, %s is not counted', (name, dose) => {
		expect(supplementNutrients(name, dose)).toBeNull();
	});
});

test('statesNutrition needs a macro above zero or a nutrient value, zero included', () => {
	const empty = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, omega3: null };
	expect(statesNutrition(empty)).toBe(false);
	expect(statesNutrition({ ...empty, calories: 5 })).toBe(true);
	expect(statesNutrition({ ...empty, omega3: 0 })).toBe(true);
});

test('isSameIngredient compares the name and the dose as an amount', () => {
	const stored = { name: 'Magnesium', ingredientsText: '450 mg' };
	expect(isSameIngredient(stored, { name: ' magnesium', ingredientsText: '450.0 mg' })).toBe(true);
	expect(isSameIngredient(stored, { name: 'Magnesium', ingredientsText: '400 mg' })).toBe(false);
	expect(isSameIngredient(stored, { name: 'Zink', ingredientsText: '450 mg' })).toBe(false);
	expect(
		isSameIngredient(
			{ name: 'Öl', ingredientsText: 'fish oil' },
			{ name: 'Öl', ingredientsText: 'Fish oil ' }
		)
	).toBe(true);
	expect(
		isSameIngredient({ name: 'Öl', ingredientsText: null }, { name: 'Öl', ingredientsText: '' })
	).toBe(true);
});
