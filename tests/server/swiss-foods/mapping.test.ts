import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ALL_NUTRIENT_KEYS, NUTRIENT_BY_KEY } from '$lib/nutrients';
import {
	SWISS_EXTENDED_KEYS,
	SWISS_KJ_CODE,
	SWISS_MACRO_CODES,
	SWISS_NUTRIENT_CODES,
	SWISS_OMEGA3_CODES,
	SWISS_OMEGA6_CODE,
	hasCoreNutrients,
	mapSwissDetail,
	normalizeSwissQuery,
	parseSwissValue,
	rankSwissHits,
	swissDetailSchema,
	swissListSchema,
	swissNameRank,
	toSearchHits
} from '$lib/server/swiss-foods/mapping';

const fixture = (name: string) =>
	JSON.parse(readFileSync(join(import.meta.dirname, '../../fixtures/swiss-foods', name), 'utf8'));

const nutrientMap = fixture('nutrient-map.json');
const egg = mapSwissDetail(swissDetailSchema.parse(fixture('food-290-de.json')));
const milk = mapSwissDetail(swissDetailSchema.parse(fixture('food-milk-en.json')));

const value = (code: string, amount: number | null, valueTypeCode: string | null, unit = 'g') => ({
	value: amount,
	valueTypeCode,
	component: { code },
	unit: { code: unit }
});

describe('the recorded egg (food id 290)', () => {
	test('maps energy and macros per 100 g', () => {
		expect(egg).toMatchObject({
			foodId: 290,
			dbid: 351760,
			name: 'Hühnerei, ganz, roh',
			category: 'Eier',
			generic: true
		});
		expect(egg.nutrients).toMatchObject({
			calories: 140,
			protein: 12.6,
			fat: 9.8,
			carbs: 0.3,
			fiber: 0
		});
		expect(hasCoreNutrients(egg.nutrients)).toBe(true);
	});

	test('maps vitamins and minerals in the app units', () => {
		expect(egg.nutrients).toMatchObject({
			vitaminA: 112,
			vitaminB12: 1.31,
			vitaminD: 2.8,
			sodium: 150,
			iodine: 39,
			selenium: 23,
			cholesterol: 350,
			salt: 0.4,
			water: 76,
			chloride: 180,
			vitaminB3: 0.05,
			vitaminB9: 67
		});
	});

	test('counts traces and values below the limit as 0 and sums omega-3', () => {
		expect(egg.nutrients.vitaminC).toBe(0);
		expect(egg.nutrients.omega3).toBe(0.06);
		expect(egg.nutrients.omega6).toBe(1.38);
		expect(egg.nutrients.alcohol).toBe(0);
		expect(egg.nutrients.starch).toBe(0);
	});

	test('leaves only keys of the app catalog and the five core values', () => {
		for (const key of Object.keys(egg.nutrients)) {
			expect([...ALL_NUTRIENT_KEYS, 'calories', 'protein', 'carbs', 'fat', 'fiber']).toContain(key);
		}
	});
});

test('the recorded English milk maps with its English name', () => {
	expect(milk.name).toBe('Whole milk, pasteurized');
	expect(hasCoreNutrients(milk.nutrients)).toBe(true);
	expect(milk.nutrients.calcium).toBeGreaterThan(0);
});

describe('the mapping is the one the crawler uses (shared fixture)', () => {
	const codes = (entries: Record<string, { code: string }>) =>
		Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, entry.code]));

	test('component codes', () => {
		expect(SWISS_NUTRIENT_CODES).toEqual(codes(nutrientMap.nutrients));
		expect(SWISS_MACRO_CODES).toEqual(codes(nutrientMap.macros));
		expect(SWISS_KJ_CODE).toBe(nutrientMap.kilojoules.code);
		expect([...SWISS_OMEGA3_CODES]).toEqual(nutrientMap.omega3.codes);
		expect(SWISS_OMEGA6_CODE).toBe(nutrientMap.omega6.code);
		expect(SWISS_EXTENDED_KEYS).toEqual([
			...Object.keys(nutrientMap.nutrients),
			'omega3',
			'omega6'
		]);
	});

	test('every key is an app nutrient and the header unit is its unit', () => {
		for (const [key, entry] of Object.entries<{ header: string }>(nutrientMap.nutrients)) {
			expect(NUTRIENT_BY_KEY.get(key), key).toBeDefined();
			expect(/\((g|mg|µg)\)\s*$/.exec(entry.header)?.[1]).toBe(NUTRIENT_BY_KEY.get(key)!.unit);
		}
	});

	test('the value types that count as 0', () => {
		for (const code of nutrientMap.zeroValues.valueTypeCodes) {
			expect(parseSwissValue(value('VITC', 3, code)), code).toEqual({
				amount: 0,
				unit: 'g',
				known: true
			});
		}
	});
});

describe('parseSwissValue', () => {
	test('a measured value is kept, a missing one is unknown', () => {
		expect(parseSwissValue(value('FAT', 3.5, 'W'))).toEqual({
			amount: 3.5,
			unit: 'g',
			known: true
		});
		expect(parseSwissValue(value('FAT', null, 'W'))).toEqual({
			amount: null,
			unit: 'g',
			known: false
		});
		expect(parseSwissValue(value('FAT', -1, null)).known).toBe(false);
		expect(parseSwissValue({ value: 1, component: { code: 'FAT' } })).toEqual({
			amount: 1,
			unit: null,
			known: true
		});
	});
});

describe('mapSwissDetail', () => {
	const detail = (values: unknown[], extra: Record<string, unknown> = {}) =>
		mapSwissDetail(
			swissDetailSchema.parse({ id: 1, foodid: 2, name: ' Apfel, roh ', values, ...extra })
		);

	test('falls back to kJ when kcal is missing and converts units', () => {
		const record = detail([
			value('ENERCJ', 418.4, 'W', 'kJ'),
			value('NA', 1.2, 'W', 'g'),
			value('VITD', 0.002, 'W', 'mg'),
			value('VITE', 3, 'W', 'IU'),
			value('FAT', 1, 'W'),
			value('FAT', 9, 'W'),
			{ broken: true }
		]);
		expect(record.nutrients.calories).toBe(100);
		expect(record.nutrients.sodium).toBe(1200);
		expect(record.nutrients.vitaminD).toBe(2);
		expect(record.nutrients.vitaminE).toBeNull();
		expect(record.nutrients.fat).toBe(1);
		expect(record.nutrients.omega3).toBeNull();
		expect(record).toMatchObject({ name: 'Apfel, roh', category: null, generic: true });
		expect(hasCoreNutrients(record.nutrients)).toBe(false);
	});

	test('reads the categories and the generic flag', () => {
		const record = detail([], {
			isgeneric: false,
			categories: [{ name: 'Früchte' }, { name: ' ' }, { name: 'Äpfel' }]
		});
		expect(record).toMatchObject({ generic: false, category: 'Früchte; Äpfel' });
		expect(detail([], { categories: 'nonsense' }).category).toBeNull();
	});

	test('no energy at all stays unknown', () => {
		expect(detail([value('ENERCC', null, 'W', 'kcal')]).nutrients.calories).toBeNull();
	});
});

describe('search hits', () => {
	const list = swissListSchema.parse(fixture('foods-ei-de.json'));

	test('toSearchHits keeps ids, names and categories', () => {
		expect(toSearchHits(list)[1]).toEqual({
			foodId: 290,
			dbid: 351760,
			name: 'Hühnerei, ganz, roh',
			category: 'Eier',
			generic: true
		});
	});

	test('normalizeSwissQuery folds case and whitespace and caps the length', () => {
		expect(normalizeSwissQuery('  Hühner\tEI  ')).toBe('hühner ei');
		expect(normalizeSwissQuery('x'.repeat(300))).toHaveLength(100);
	});

	test('swissNameRank orders name, head, start, word start, anywhere', () => {
		expect(swissNameRank('apfel', 'Apfel')).toBe(0);
		expect(swissNameRank('apfel', 'Apfel, roh')).toBe(1);
		expect(swissNameRank('apfel', 'Apfelmus')).toBe(2);
		expect(swissNameRank('apfel', 'Getrockneter Apfel')).toBe(3);
		expect(swissNameRank('apfel', 'Bratapfel')).toBe(4);
	});

	test('rankSwissHits puts the best names, then generic, then short names first', () => {
		const hit = (name: string, generic = true) => ({
			foodId: name.length,
			dbid: name.length,
			name,
			category: null,
			generic
		});
		const ranked = rankSwissHits('ei', [
			hit('Bratapfel mit Ei'),
			hit('Ei, Spiegelei'),
			hit('Eierteigwaren', false),
			hit('Eierteig'),
			hit('Ei')
		]);
		expect(ranked.map((h) => h.name)).toEqual([
			'Ei',
			'Ei, Spiegelei',
			'Eierteig',
			'Eierteigwaren',
			'Bratapfel mit Ei'
		]);
	});
});
