import { describe, expect, test } from 'vitest';
import {
	draftFromIngredient,
	emptyIngredient,
	ingredientHint,
	ingredientPayload,
	ingredientValid,
	type StoredIngredient
} from '$lib/components/supplements/ingredient-draft';

const stored = (
	name: string,
	ingredientsText: string | null,
	food: Record<string, unknown> = {},
	servings = 1
): StoredIngredient => ({ foodId: 'food-1', servings, food: { name, ingredientsText, ...food } });

const macros = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

describe('ingredientPayload', () => {
	test('an untouched ingredient keeps its food and servings', () => {
		const draft = draftFromIngredient(stored('Magnesium', '450 mg', {}, 2));
		expect(ingredientPayload(draft, 3)).toEqual({ foodId: 'food-1', servings: 2, sortOrder: 3 });
	});

	test('a new dose is saved as a new food with the amount it spells out', () => {
		const draft = draftFromIngredient(stored('Omega3', '2.0 capsules', macros));
		expect(ingredientPayload({ ...draft, dosage: 600, dosageUnit: 'mg' }, 0)).toEqual({
			food: {
				name: 'Omega3',
				servingSize: 1,
				servingUnit: 'g',
				...macros,
				omega3: 0.6,
				ingredientsText: '600 mg'
			},
			servings: 1,
			sortOrder: 0
		});
	});

	test('a new name keeps what the same dose is known to contain, and its label', () => {
		const draft = draftFromIngredient(
			stored('Fish oil', '2 capsules, lemon', { ...macros, calories: 18, omega3: 0.6 }, 2)
		);
		expect(ingredientPayload({ ...draft, name: 'Omega-3 forte ' }, 0)).toMatchObject({
			food: {
				name: 'Omega-3 forte',
				calories: 18,
				omega3: 0.6,
				ingredientsText: '2 capsules, lemon'
			},
			servings: 2
		});
	});

	test('a new name that is another nutrient does not keep the old one', () => {
		const draft = draftFromIngredient(stored('Magnesium', '10 mg', { ...macros, magnesium: 10 }));
		const { food } = ingredientPayload({ ...draft, name: 'Zinc' }, 0);
		expect(food).toMatchObject({ zinc: 10 });
		expect(food).not.toHaveProperty('magnesium');
	});

	test('a dose with more than two decimals survives a rename', () => {
		const draft = draftFromIngredient(stored('Kreatin', '0.125 g'));
		expect(draft.dosage).toBe(0.13);
		expect(ingredientPayload({ ...draft, name: 'Creatine' }, 0).food?.ingredientsText).toBe(
			'0.125 g'
		);
	});
});

describe('ingredientHint', () => {
	test('names what counts, servings included', () => {
		const draft = draftFromIngredient(
			stored('ZMA', '3 capsules', { magnesium: 225, zinc: 15, vitaminB6: 5.5, iron: null }, 2)
		);
		expect(ingredientHint(draft)).toEqual({
			kind: 'counts',
			nutrients: [
				{ name: 'Magnesium', amount: '450 mg' },
				{ name: 'Zinc', amount: '30 mg' },
				{ name: 'Vitamin B6', amount: '11 mg' }
			]
		});
	});

	test('reads the dose of a nutrient and says when it cannot', () => {
		const row = { ...emptyIngredient(), name: 'Vitamin D3', dosage: 1000 };
		expect(ingredientHint({ ...row, dosageUnit: 'IU' })).toEqual({
			kind: 'counts',
			nutrients: [{ name: 'Vitamin D', amount: '25 µg' }]
		});
		expect(ingredientHint({ ...row, dosageUnit: 'drops' })).toEqual({ kind: 'not-counted' });
	});

	test('says nothing about an empty row or something that is no nutrient', () => {
		expect(ingredientHint({ ...emptyIngredient(), name: 'Omega3' })).toBeNull();
		expect(ingredientHint({ name: 'Ashwagandha', dosage: 2, dosageUnit: 'capsules' })).toBeNull();
	});
});

test('ingredientValid needs a name and a dose, stored labels included', () => {
	expect(ingredientValid(emptyIngredient())).toBe(false);
	expect(ingredientValid({ name: 'Zinc', dosage: 0, dosageUnit: 'mg' })).toBe(false);
	expect(ingredientValid({ name: 'Zinc', dosage: 10, dosageUnit: 'mg' })).toBe(true);
	expect(ingredientValid(draftFromIngredient(stored('Oil', 'one spoon')))).toBe(true);
	expect(ingredientValid(draftFromIngredient(stored('Oil', null)))).toBe(false);
});
