import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { mergeOffProduct } from '$lib/server/food-enrichment/merge';
import { backoffMs } from '$lib/server/food-enrichment/worker';
import {
	mergeSwissNutrients,
	pickSwissMatch,
	swissNameCandidates
} from '$lib/server/swiss-foods/match';
import { servingUnitValues } from '$lib/units';
import { randomizer, record, write } from './lib';

const r = randomizer(11);
const keys = [...ALL_NUTRIENT_KEYS.slice(0, 6), 'iron', 'salt', 'sodium'] as const;

const parts = [
	'Ei',
	'Hühnerei',
	'Huehnerei',
	'Milch',
	'ganz',
	'roh',
	'raw',
	'gekocht',
	'roher',
	''
];
const segment = () => Array.from({ length: 1 + r.int(2) }, () => r.pick(parts)).join(' ');
const name = () => Array.from({ length: 1 + r.int(3) }, segment).join(r.pick([', ', ',', ' , ']));
const near = (s: string) =>
	r.chance(0.6) ? s : r.chance(0.5) ? `${s}, ${segment()}` : s.replace('ei', 'eier');

const brands = [
	null,
	'',
	' ',
	'Migros',
	'Swiss Food Composition Database, FSVO',
	' Schweizer Nährwertdatenbank, BLV '
];
const matchFood = (label: string) => ({
	name: label,
	brand: r.chance(0.7) ? null : r.pick(brands),
	barcode: r.chance(0.9) ? null : r.pick(['', '  ', '7610000000017']),
	servingSize: r.pick([100, 100, 50, 0, 1]),
	servingUnit: r.chance(0.8) ? ('g' as const) : r.pick(servingUnitValues),
	calories: r.pick([140, 140, 141, 70, 1.4, 400, 0]),
	protein: r.pick([12.6, 12.6, 6.3, 0, 30]),
	carbs: r.pick([0.3, 0.15, 0, 5]),
	fat: r.pick([9.8, 4.9, 0, 20])
});

const swissValue = () => r.pick([null, 0, 0.0000001, 1.23456789, 12.5, 100, -1]);
const swissRecord = (label: string, id: number) => ({
	foodId: id,
	lang: 'de',
	dbid: id,
	name: label,
	category: null,
	generic: r.chance(0.9),
	dbVersion: null,
	fetchedAt: new Date(0),
	nutrients: {
		calories: r.pick([140, 140, 150, null, 400]),
		protein: r.pick([12.6, 13, null, 0]),
		carbs: r.pick([0.3, 2, null]),
		fat: r.pick([9.8, 11, null]),
		fiber: r.pick([0, null, 2]),
		...Object.fromEntries(keys.filter(() => r.chance(0.6)).map((key) => [key, swissValue()]))
	}
});

const matches = Array.from({ length: 800 }, () => {
	const label = name();
	const records = Array.from({ length: r.int(5) }, (_, i) => swissRecord(near(label), i + 1));
	return [matchFood(label), records] as const;
});

const stored = () => ({
	servingSize: r.pick([100, 15, 250, 0, 0.5, 2]),
	servingUnit: r.pick(servingUnitValues),
	nutriScore: r.pick([null, 'a', 'e']),
	novaGroup: r.pick([null, 1, 4]),
	additives: r.pick([null, [], ['en:e1']]),
	ingredientsText: r.pick([null, '', '  ', 'Zucker']),
	imageUrl: r.pick([null, '', '/uploads/a.webp', 'https://example.com/a.png']),
	...Object.fromEntries(keys.map((key) => [key, r.pick([null, null, 0, 5])]))
});
const images = [
	null,
	'',
	'https://images.openfoodfacts.org/a.jpg',
	'https://images.openfoodfacts.net/a.jpg',
	'HTTPS://IMAGES.openfoodfacts.org/a.jpg',
	'http://images.openfoodfacts.org/a.jpg',
	'https://images.openfoodfacts.org:444/a.jpg',
	'https://image.migros.ch/a.jpg',
	'/uploads/a.webp',
	'not a url',
	`https://images.openfoodfacts.org/${'a'.repeat(2100)}`
];
const product = () => ({
	nutriScore: r.pick([null, 'a', 'b', 'e']),
	novaGroup: r.pick([null, 1, 2, 4]),
	additives: r.pick([[], ['en:e2', 'en:e3']]),
	ingredientsText: r.pick([null, '', ' ', 'Mehl']),
	imageUrl: r.pick(images),
	...Object.fromEntries(
		ALL_NUTRIENT_KEYS.map((key) => [
			key,
			keys.includes(key as never) ? r.pick([null, 0, 1.23456789, 1e-9, 5000, -2]) : null
		])
	)
});

write('foods/adopt', {
	nameCandidates: record(
		swissNameCandidates,
		Array.from({ length: 400 }, () => {
			const label = name();
			const hits = Array.from({ length: r.int(6) }, (_, i) => ({
				foodId: i,
				dbid: i,
				name: near(label),
				category: null,
				generic: r.chance(0.8)
			}));
			return [label, hits] as [string, typeof hits];
		})
	),
	pickMatch: record((food: any, records: any) => pickSwissMatch(food, records)?.foodId ?? null, [
		...matches
	] as [object, object[]][]),
	mergeNutrients: record(
		(food: any, nutrients: any, scale: number) =>
			mergeSwissNutrients(food, { nutrients } as never, scale),
		Array.from(
			{ length: 300 },
			() =>
				[stored(), swissRecord('x', 1).nutrients, r.pick([1, 0.5, 0.15, 2.3])] as [
					object,
					object,
					number
				]
		)
	)
});

write('enrichment', {
	backoff: record(
		backoffMs,
		[1, 2, 3, 4, 5].flatMap((attempt) =>
			[null, 0, 1, 5, 6, 119, 120, 121, 3600].map(
				(seconds) => [attempt, seconds] as [number, number | null]
			)
		)
	),
	mergeProduct: record(
		mergeOffProduct as (food: object, product: any) => unknown,
		Array.from({ length: 600 }, () => [stored(), product()] as [object, object])
	)
});
