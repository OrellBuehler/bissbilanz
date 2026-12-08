import { describe, expect, test } from 'vitest';
import { RDA_VALUES, SWISS_REFERENCE_VALUES } from '../../src/lib/analytics/constants.generated';
import {
	customReferenceMax,
	customReferenceValue,
	customReferencesPayload,
	firstInvalidCustomReference,
	nutrientReferenceSet,
	nutrientReferenceTable,
	referenceValueFor,
	referenceValues,
	REFERENCE_KEYS,
	storedCustomReferences
} from '../../src/lib/analytics/nutrient-reference-sets';

const byKey = (table: ReturnType<typeof nutrientReferenceTable>) =>
	new Map(table.map((entry) => [entry.nutrientKey, entry]));

describe('Swiss reference table', () => {
	test('covers every US nutrient but chromium, in the same units', () => {
		const us = new Map(RDA_VALUES.map((entry) => [entry.nutrientKey, entry]));
		expect(new Set(SWISS_REFERENCE_VALUES.map((entry) => entry.nutrientKey))).toEqual(
			new Set(REFERENCE_KEYS.filter((key) => key !== 'chromium'))
		);
		for (const entry of SWISS_REFERENCE_VALUES) {
			expect(entry.unit, entry.nutrientKey).toBe(us.get(entry.nutrientKey)!.unit);
			expect(entry.rdaMale, entry.nutrientKey).toBeGreaterThan(0);
			expect(entry.rdaFemale, entry.nutrientKey).toBeGreaterThan(0);
		}
	});

	test('has an EAR (EFSA AR) below every PRI except vitamin D, iodine, thiamin and niacin', () => {
		const withoutAr = SWISS_REFERENCE_VALUES.filter(
			(entry) => entry.earMale === null || entry.earFemale === null
		).map((entry) => entry.nutrientKey);
		const pris = SWISS_REFERENCE_VALUES.filter((entry) => entry.referenceType === 'rda');
		expect(pris.map((entry) => entry.nutrientKey).filter((key) => withoutAr.includes(key))).toEqual(
			['vitaminD', 'vitaminB1', 'vitaminB3', 'iodine']
		);
		for (const entry of SWISS_REFERENCE_VALUES) {
			if (entry.referenceType !== 'rda') {
				expect(entry.earMale, entry.nutrientKey).toBeNull();
				expect(entry.earFemale, entry.nutrientKey).toBeNull();
			} else if (entry.earMale !== null && entry.earFemale !== null) {
				expect(entry.earMale, entry.nutrientKey).toBeGreaterThan(0);
				expect(entry.earMale, entry.nutrientKey).toBeLessThan(entry.rdaMale);
				expect(entry.earFemale, entry.nutrientKey).toBeGreaterThan(0);
				expect(entry.earFemale, entry.nutrientKey).toBeLessThan(entry.rdaFemale);
			}
		}
		const ch = byKey(nutrientReferenceTable('ch'));
		expect(ch.get('vitaminA')).toMatchObject({ earMale: 570, earFemale: 490 });
		expect(ch.get('iron')).toMatchObject({ earMale: 6, earFemale: 7 });
		expect(ch.get('zinc')).toMatchObject({ earMale: 9.3, earFemale: 7.6 });
		expect(ch.get('calcium')).toMatchObject({ earMale: 750, earFemale: 750 });
	});

	test('holds the FSVO values the PR cites', () => {
		const ch = byKey(nutrientReferenceTable('ch'));
		expect(ch.get('vitaminD')).toMatchObject({ rdaMale: 15, rdaFemale: 15, referenceType: 'rda' });
		expect(ch.get('calcium')).toMatchObject({ rdaMale: 950, rdaFemale: 950 });
		expect(ch.get('iron')).toMatchObject({ rdaMale: 11, rdaFemale: 16, referenceType: 'rda' });
		expect(ch.get('zinc')).toMatchObject({ rdaMale: 11.7, rdaFemale: 9.3 });
		expect(ch.get('sodium')).toMatchObject({ rdaMale: 2000, referenceType: 'cdrr' });
		expect(ch.get('fiber')).toMatchObject({ rdaMale: 30, per1000Kcal: null, referenceType: 'ai' });
		expect(ch.get('vitaminB1')?.per1000Kcal).toBeCloseTo(0.1 * 4.184, 9);
		expect(ch.get('vitaminB3')?.per1000Kcal).toBeCloseTo(1.6 * 4.184, 9);
	});
});

describe('nutrientReferenceSet', () => {
	test('matches the three sets exactly and reads anything else as US', () => {
		expect(nutrientReferenceSet('us')).toBe('us');
		expect(nutrientReferenceSet('ch')).toBe('ch');
		expect(nutrientReferenceSet('custom')).toBe('custom');
		for (const other of ['CH', '', 'eu', null, undefined, 3]) {
			expect(nutrientReferenceSet(other)).toBe('us');
		}
	});
});

describe('nutrientReferenceTable', () => {
	test('keeps the US order and keys for every set', () => {
		for (const set of ['us', 'ch', 'custom', 'eu']) {
			expect(nutrientReferenceTable(set, { iron: 18 }).map((e) => e.nutrientKey)).toEqual(
				REFERENCE_KEYS
			);
		}
	});

	test('US is the US table, marked as such', () => {
		const table = nutrientReferenceTable('us', { iron: 18 });
		expect(table.map(({ source: _source, ...entry }) => entry)).toEqual(RDA_VALUES);
		expect(table.every((entry) => entry.source === 'us')).toBe(true);
	});

	test('Swiss takes its own entries and the US one for chromium', () => {
		const ch = byKey(nutrientReferenceTable('ch'));
		expect(ch.get('iron')?.source).toBe('ch');
		expect(ch.get('chromium')).toMatchObject({ source: 'us', rdaMale: 35 });
	});

	test('custom values are sex-neutral AIs, a ceiling for sodium, never energy-scaled', () => {
		const table = byKey(
			nutrientReferenceTable('custom', { iron: 18, sodium: 1500, fiber: 35, bogus: 4 })
		);
		expect(table.get('iron')).toMatchObject({
			rdaMale: 18,
			rdaFemale: 18,
			earMale: null,
			earFemale: null,
			referenceType: 'ai',
			per1000Kcal: null,
			source: 'custom'
		});
		expect(table.get('sodium')).toMatchObject({ referenceType: 'cdrr', source: 'custom' });
		expect(table.get('fiber')).toMatchObject({ rdaMale: 35, per1000Kcal: null });
		expect(table.get('zinc')?.source).toBe('us');
		expect(table.has('bogus')).toBe(false);
	});

	test('custom without a map, or with an inherited key only, is the US table', () => {
		expect(nutrientReferenceTable('custom').every((e) => e.source === 'us')).toBe(true);
		const inherited = Object.create({ iron: 18 }) as Record<string, unknown>;
		expect(byKey(nutrientReferenceTable('custom', inherited)).get('iron')?.source).toBe('us');
	});
});

describe('custom value bounds', () => {
	test('accepts values above 0 up to 100 times the larger US value', () => {
		expect(customReferenceMax('iron')).toBe(1800);
		expect(customReferenceMax('bogus')).toBeNull();
		expect(customReferenceValue('iron', 1800)).toBe(1800);
		expect(customReferenceValue('iron', 0.5)).toBe(0.5);
		for (const bad of [0, -1, 1801, Number.NaN, Number.POSITIVE_INFINITY, '18', null]) {
			expect(customReferenceValue('iron', bad)).toBeNull();
		}
		expect(customReferenceValue('bogus', 5)).toBeNull();
	});

	test('rounds the bound so the shown maximum is accepted', () => {
		expect(customReferenceMax('manganese')).toBe(230);
		expect(customReferenceValue('manganese', 230)).toBe(230);
		expect(customReferenceValue('manganese', 230.01)).toBeNull();
		expect(firstInvalidCustomReference({ manganese: 230 })).toBeNull();
	});
});

describe('settings editor helpers', () => {
	test('reads only the usable stored values', () => {
		const values = storedCustomReferences({ iron: 18, zinc: -2, bogus: 3 });
		expect(Object.keys(values)).toEqual(REFERENCE_KEYS);
		expect(values.iron).toBe(18);
		expect(values.zinc).toBeNull();
		expect(storedCustomReferences(null).iron).toBeNull();
	});

	test('names the first field out of bounds', () => {
		expect(firstInvalidCustomReference({ iron: 18, vitaminD: null })).toBeNull();
		expect(firstInvalidCustomReference({ zinc: 0, iron: 5000 })).toBe('iron');
	});

	test('sends only the filled fields, and null when none is', () => {
		expect(customReferencesPayload({ iron: 20, zinc: null, vitaminD: undefined }, null)).toEqual({
			iron: 20
		});
		expect(customReferencesPayload({ iron: null }, null)).toBeNull();
		expect(customReferencesPayload({ bogus: 3 }, null)).toBeNull();
	});

	test('leaves out a value equal to the US one the field falls back to', () => {
		expect(customReferencesPayload(referenceValues('us', null), null)).toBeNull();
		expect(customReferencesPayload(referenceValues('us', 'male'), 'male')).toBeNull();
		expect(customReferencesPayload({ iron: 8, zinc: 12 }, 'male')).toEqual({ zinc: 12 });
		expect(customReferencesPayload({ iron: 8 }, 'female')).toEqual({ iron: 8 });
		expect(customReferencesPayload({ iron: 18, fiber: 38 }, null)).toBeNull();

		const swiss = customReferencesPayload(referenceValues('ch', 'female'), 'female');
		expect(swiss).toMatchObject({ iron: 16, calcium: 950, vitaminC: 95 });
		expect(swiss).not.toHaveProperty('chromium');
		expect(swiss).not.toHaveProperty('vitaminD');
	});

	test('copies the values for the sex, or the stricter one without it', () => {
		const sodium = RDA_VALUES.find((e) => e.nutrientKey === 'sodium')!;
		const iron = RDA_VALUES.find((e) => e.nutrientKey === 'iron')!;
		expect(referenceValueFor(iron, 'male')).toBe(8);
		expect(referenceValueFor(iron, 'female')).toBe(18);
		expect(referenceValueFor(iron, null)).toBe(18);
		expect(referenceValueFor({ ...sodium, rdaMale: 2300, rdaFemale: 2000 }, null)).toBe(2000);

		const swiss = referenceValues('ch', 'female');
		expect(Object.keys(swiss)).toEqual(REFERENCE_KEYS);
		expect(swiss).toMatchObject({ iron: 16, calcium: 950, vitaminB1: 0.78, chromium: 25 });
		expect(referenceValues('us', null)).toMatchObject({ iron: 18, sodium: 2300 });
	});
});
