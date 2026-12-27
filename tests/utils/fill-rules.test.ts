import { describe, expect, test } from 'vitest';
import {
	chosenMealTypes,
	DEFAULT_FILL_RULES,
	parseFillRules,
	toggleMealType
} from '$lib/utils/fill-rules';

describe('fill rules', () => {
	test('start as the defaults, also from something unreadable', () => {
		for (const raw of [null, 'x', 'null', '{}']) {
			expect(parseFillRules(raw)).toEqual(DEFAULT_FILL_RULES);
		}
	});

	test('are remembered', () => {
		const rules = {
			mealTypes: ['Breakfast'],
			onlyRated: true,
			maxPerWeek: 5,
			useLeftovers: false
		};
		expect(parseFillRules(JSON.stringify(rules))).toEqual(rules);
	});

	test('an empty list or a count out of range is the default', () => {
		const rules = parseFillRules('{"mealTypes":[],"maxPerWeek":9}');
		expect(rules.mealTypes).toEqual(['Lunch', 'Dinner']);
		expect(rules.maxPerWeek).toBe(2);
	});

	test('keep the user order and fall back when a meal type is gone', () => {
		const available = ['Dinner', 'Lunch', 'Brunch'];
		const rules = { ...DEFAULT_FILL_RULES, mealTypes: ['Brunch', 'Dinner'] };
		expect(chosenMealTypes(rules, available)).toEqual(['Dinner', 'Brunch']);
		expect(chosenMealTypes({ ...rules, mealTypes: ['Gone'] }, available)).toEqual([
			'Dinner',
			'Lunch'
		]);
	});

	test('the last meal type cannot be unticked', () => {
		expect(toggleMealType(['Lunch'], 'Dinner')).toEqual(['Lunch', 'Dinner']);
		expect(toggleMealType(['Lunch', 'Dinner'], 'Lunch')).toEqual(['Dinner']);
		expect(toggleMealType(['Dinner'], 'Dinner')).toEqual(['Dinner']);
	});
});
