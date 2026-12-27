import { describe, expect, test } from 'vitest';
import type { FoodPackagePreview } from './plan';
import { previewStream } from './preview-stream';

const preview = (foods: number, recipes: number) =>
	({
		packageHash: 'abc',
		formatVersion: 1,
		exportedAt: null,
		totals: { foods, recipes, images: 0 },
		newFoods: { count: 0, ingredientOnly: 0, samples: [], items: [] },
		newRecipes: { count: 0, samples: [] },
		conflicts: {
			foods: Array.from({ length: foods }, (_, index) => ({ ref: `f${index}`, name: 'Müsli "x"' })),
			recipes: Array.from({ length: recipes }, (_, index) => ({ ref: `r${index}` }))
		},
		issues: []
	}) as unknown as FoodPackagePreview;

describe('previewStream', () => {
	test.each([
		[0, 0],
		[1, 0],
		[0, 2],
		[500, 1],
		[1201, 501]
	])('carries the whole preview with %i food and %i recipe conflicts', async (foods, recipes) => {
		const value = preview(foods, recipes);
		expect(await new Response(previewStream(value)).json()).toEqual(value);
	});
});
