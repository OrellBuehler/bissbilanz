import { describe, expect, test } from 'vitest';
import { externalGroups, swissItem } from '$lib/components/entries/log-food/items';

const product = {
	id: '290',
	name: 'Hühnerei, ganz, roh',
	brand: 'Schweizer Nährwertdatenbank, BLV',
	category: 'Eier',
	generic: true,
	language: 'de',
	servingSize: 100,
	servingUnit: 'g',
	calories: 140,
	protein: 12.6,
	carbs: 0.3,
	fat: 9.8,
	fiber: 0,
	sourceName: 'Schweizer Nährwertdatenbank, BLV',
	sourceUrl: 'https://naehrwertdaten.ch'
} as Parameters<typeof swissItem>[0];

const online = (name: string) => ({
	...swissItem(product),
	key: `off:${name}`,
	kind: 'off' as const,
	name
});

describe('swissItem', () => {
	test('is a row per 100 g with its source as the brand', () => {
		expect(swissItem(product)).toEqual({
			key: 'swiss:290',
			kind: 'swiss',
			id: '290',
			name: 'Hühnerei, ganz, roh',
			brand: 'Schweizer Nährwertdatenbank, BLV',
			calories: 140,
			protein: 12.6,
			carbs: 0.3,
			fat: 9.8,
			fiber: 0,
			servingSize: 100,
			servingUnit: 'g',
			source: 'Schweizer Nährwertdatenbank, BLV'
		});
	});
});

describe('externalGroups', () => {
	test('keeps the Swiss group apart from the catalog and Open Food Facts', () => {
		const groups = externalGroups([], [swissItem(product)], [online('Eier Bio')]);
		expect(groups.swiss.map((item) => item.key)).toEqual(['swiss:290']);
		expect(groups.online.map((item) => item.name)).toEqual(['Eier Bio']);
	});

	test('leaves out hits named like a food the user already has', () => {
		const groups = externalGroups(
			[{ name: 'hühnerei, GANZ, roh' }, { name: 'Eier Bio' }],
			[swissItem(product)],
			[online('Eier bio'), online('Eiernudeln')]
		);
		expect(groups.swiss).toEqual([]);
		expect(groups.online.map((item) => item.name)).toEqual(['Eiernudeln']);
	});
});
