import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { decodeFoodCursor, encodeFoodCursor } from '$lib/server/food-cursor';
import {
	groupBySimilarNameAndMacros,
	macrosSimilar,
	normalize,
	similarity
} from '$lib/server/food-duplicates';
import {
	computeMergedFood,
	rescaleIngredient,
	servingsRescaleFactor
} from '$lib/server/food-merge';
import { servingUnitValues } from '$lib/units';
import { randomizer, record, write } from './lib';

const r = randomizer(7);
const id = '0123abcd-4567-89ef-0123-456789ABCDEF';
const raw = [
	`2026-03-02T09:00:00.123456Z|${id}`,
	`2026-13-02T09:00:00.123456Z|${id}`,
	`2026-02-31T09:00:00.123456Z|${id}`,
	`2026-03-02T24:00:00.000000Z|${id}`,
	`2026-03-02T24:00:01.000000Z|${id}`,
	`2026-03-02T23:59:60.000000Z|${id}`,
	`2026-03-00T09:00:00.000000Z|${id}`,
	`0000-01-01T00:00:00.000000Z|${id}`,
	`2026-03-02T09:00:00.123Z|${id}`,
	`2026-03-02t09:00:00.123456z|${id}`,
	`2026-03-02T09:00:00.123456Z|${id}\n`,
	`2026-03-02T09:00:00.123456Z|nope`,
	''
];
const good = Buffer.from(raw[0]).toString('base64url');
const extra = ['=', '*', ' ', '\n', '+', '/', '-', '_', 'é', '☃', 'Ł', 'Ľ', 'ĭ', '🍮', 'A', 'z'];
const mutate = () => {
	let s = r.chance(0.8) ? good : Buffer.from(r.pick(raw)).toString('base64');
	for (let i = r.int(4); i >= 0; i--) {
		const at = r.int(s.length + 1);
		s = s.slice(0, at) + r.pick(extra) + s.slice(at + r.int(2));
	}
	return s;
};
const cursors = [
	...raw.map((text) => Buffer.from(text).toString('base64url')),
	...raw.map((text) => Buffer.from(text).toString('base64')),
	good,
	...Array.from({ length: 400 }, mutate)
];

const words = [
	'Müller',
	'Mueller',
	'MÜLLERMILCH',
	'Milch',
	'Schoko',
	'schoko',
	'Crème',
	'brûlée',
	'İstanbul',
	'ΟΔΟΣ',
	'한글',
	'ﬁne',
	'Å',
	'🍮',
	'焦糖',
	'M-Classic',
	'Migros',
	'Migros,',
	'3.5%',
	'|',
	''
];
const gaps = [' ', '  ', '\t', '\n', '\u00a0', '\u2028', '\ufeff', ''];
const text = () => {
	let out = r.pick(gaps);
	for (let i = r.int(3); i >= 0; i--) out += r.pick(words) + r.pick(gaps);
	return out;
};
const near = (s: string) => {
	const at = r.int(s.length + 1);
	const out = s.slice(0, at) + r.pick(['', 'a', 'n', ' ', 'é', 's']) + s.slice(at + r.int(2));
	return out.isWellFormed() ? out : s;
};
const names = [
	...words,
	'Apfelmus fein',
	'Apfelmus feinn',
	...Array.from({ length: 150 }, text)
].map((s) => (r.chance(0.1) ? s + '\u0301' : s));
const pairs = Array.from({ length: 500 }, () => {
	const a = r.pick(names);
	return [a, r.chance(0.5) ? near(near(a)) : r.pick(names)] as [string, string];
});

const amount = () =>
	r.pick([0, 0.01, 0.05, 0.1, 0.4, 0.5, 1, 9, 10, 11, 100, 105, 111.2, 250, 1e6]) *
	r.pick([1, 1, 1, 1.05, 1.1, 1.12, 0.9]);
const sizes = () => r.pick([0, 0.5, 1, 30, 100, 150, 240, 1000]);
const macros = () => ({
	servingSize: sizes(),
	servingUnit: r.pick(servingUnitValues),
	calories: amount(),
	protein: amount(),
	carbs: amount(),
	fat: amount()
});

const profile = () => ({
	...macros(),
	servingSize: r.pick([1, 100, 100, 100.5]),
	servingUnit: r.pick(['g', 'g', 'ml', 'kg'] as const),
	calories: r.pick([0, 40, 100, 105, 111, 112, 123]),
	protein: r.pick([0, 0.04, 0.3, 3, 3.3]),
	carbs: r.pick([0, 10, 10.9]),
	fat: r.pick([0, 1])
});
const barcodes = [
	null,
	null,
	null,
	'4000000000017',
	'04000000000017',
	'5000000000011',
	'2012345678901'
];
const brands = [null, null, 'Migros', 'Migros, M-Classic', 'Coop', 'Müller', 'Müllerr', ''];
const rowSets = Array.from({ length: 250 }, () => {
	const stems = [r.pick(names), 'Joghurt nature', 'Joghurt natur'];
	const shared = profile();
	const rows = Array.from({ length: r.int(12) }, (_, i) => ({
		id: `${r.pick(['b', 'a', 'z'])}-${i}`,
		name: r.chance(0.8) ? near(r.pick(stems)) : r.pick(stems),
		brand: r.pick(brands),
		barcode: r.pick(barcodes),
		...(r.chance(0.6) ? shared : profile())
	}));
	return [rows] as [typeof rows];
});

const value = (): unknown =>
	r.pick([null, null, '', '  ', 'x', 'Ä', 0, 1.5, false, true, [], ['en:e1']]);
const fields = [
	'name',
	'brand',
	'servingSize',
	'servingUnit',
	'calories',
	...ALL_NUTRIENT_KEYS.slice(0, 4),
	'barcode',
	'isFavorite',
	'rating',
	'ratingNote',
	'nutriScore',
	'novaGroup',
	'additives',
	'ingredientsText',
	'imageUrl'
];
const food = () =>
	Object.fromEntries(
		fields
			.filter(() => r.chance(0.8))
			.map((key) => [key, key === 'isFavorite' ? r.chance(0.5) : value()])
	);

write('foods', {
	normalize: record(
		normalize,
		names.map((s) => [s] as [string])
	),
	similarity: record(similarity, pairs),
	macrosSimilar: record(
		macrosSimilar,
		Array.from({ length: 600 }, () => {
			const a = macros();
			const b = r.chance(0.5) ? { ...a, calories: a.calories * r.pick([1, 1.1, 1.12]) } : macros();
			return [a, b] as [typeof a, typeof a];
		})
	),
	groupSimilar: record((rows) => groupBySimilarNameAndMacros(rows), rowSets),
	computeMergedFood: record(
		computeMergedFood as (a: object, b: object) => unknown,
		Array.from({ length: 300 }, () => [food(), food()] as [object, object])
	),
	rescale: record(
		(source: any, keeper: any, ingredient: any) => ({
			factor: servingsRescaleFactor(source, keeper),
			ingredient: rescaleIngredient(ingredient, source, keeper)
		}),
		Array.from({ length: 500 }, () => {
			const serving = () => ({ servingSize: sizes(), servingUnit: r.pick(servingUnitValues) });
			return [
				serving(),
				serving(),
				{ quantity: amount(), servingUnit: r.pick(servingUnitValues) }
			] as [object, object, object];
		})
	),
	decodeFoodCursor: record(
		decodeFoodCursor,
		cursors.map((cursor) => [cursor] as [string])
	),
	encodeFoodCursor: record(
		encodeFoodCursor,
		raw.map(
			(text) => [{ timestamp: text.split('|')[0], id }] as [{ timestamp: string; id: string }]
		)
	)
});
