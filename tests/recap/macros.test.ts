import { describe, expect, test } from 'vitest';
import { cardRows } from '$lib/recap/card';
import { macrosAscending } from '$lib/recap/macros';
import type { Recap } from '$lib/recap/types';

const recap = (macros: Recap['macros']) => ({ macros }) as Recap;

describe('the order of the macros', () => {
	test('goes from the smallest to the largest', () => {
		expect(macrosAscending({ protein: 31, carbs: 71, fat: 25, fiber: 7 })).toEqual([
			'fiber',
			'fat',
			'protein',
			'carbs'
		]);
		expect(macrosAscending({ protein: 40, carbs: 8, fat: 60, fiber: 9 })).toEqual([
			'carbs',
			'fiber',
			'protein',
			'fat'
		]);
	});

	test('the share card uses it, so the smallest is never the last of the four', () => {
		const rows = cardRows(recap({ protein: 31e3, carbs: 71e3, fat: 25e3, fiber: 7.5e3 }), 'macros');
		expect(rows.map((row) => row.label)).toEqual(['Fiber', 'Fat', 'Protein', 'Carbs']);
		expect(rows.map((row) => row.figure)).toEqual(['7.5', '25', '31', '71']);
	});
});
