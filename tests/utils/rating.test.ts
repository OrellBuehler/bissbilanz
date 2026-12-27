import { describe, expect, test } from 'vitest';
import { groupByRating, starsLabel } from '$lib/utils/rating';

describe('groupByRating', () => {
	test('goes from five stars to one, keeps the given order and skips empty groups', () => {
		const items = [
			{ id: 'a', rating: 4 },
			{ id: 'b', rating: 5 },
			{ id: 'c', rating: 4 },
			{ id: 'd', rating: 1 },
			{ id: 'e', rating: null },
			{ id: 'f' }
		];
		expect(groupByRating(items).map((g) => [g.rating, g.items.map((i) => i.id)])).toEqual([
			[5, ['b']],
			[4, ['a', 'c']],
			[1, ['d']]
		]);
	});
});

test('starsLabel names one star in the singular', () => {
	expect(starsLabel(1)).toBe('1 star');
	expect(starsLabel(4)).toBe('4 stars');
});
