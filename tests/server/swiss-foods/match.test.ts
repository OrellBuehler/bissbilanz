import { describe, expect, test, vi } from 'vitest';

vi.mock('$lib/server/db', () => ({ getDB: vi.fn() }));

const { isSwissCandidate, mergeSwissNutrients, pickSwissMatch, swissNameCandidates } =
	await import('$lib/server/swiss-foods/match');
type Stored = import('$lib/server/swiss-foods').StoredSwissFood;

const record = (
	foodId: number,
	name: string,
	nutrients: Record<string, number | null> = {},
	generic = true
): Stored => ({
	foodId,
	lang: 'de',
	dbid: foodId + 1000,
	name,
	category: 'Eier',
	generic,
	nutrients: { calories: 140, protein: 12.6, carbs: 0.3, fat: 9.8, fiber: 0, ...nutrients },
	dbVersion: 'V 7.1',
	fetchedAt: new Date()
});

const egg = {
	name: 'Hühnerei',
	brand: null as string | null,
	barcode: null as string | null,
	servingSize: 60,
	servingUnit: 'g' as const,
	calories: 84,
	protein: 7.6,
	carbs: 0.2,
	fat: 5.9
};

const RAW = record(290, 'Hühnerei, ganz, roh', { vitaminB12: 1.31 });
const BOILED = record(1070, 'Hühnerei, ganz, festgekocht', { calories: 150 });
const YOLK = record(410, 'Hühnereigelb, roh (Eidotter)', { calories: 320, fat: 28 });

describe('isSwissCandidate', () => {
	test('a generic food by weight, or one that already came from the database', () => {
		expect(isSwissCandidate(egg)).toBe(true);
		expect(isSwissCandidate({ ...egg, barcode: ' ' })).toBe(true);
		expect(isSwissCandidate({ ...egg, barcode: '7610000000000' })).toBe(false);
		expect(
			isSwissCandidate({
				...egg,
				brand: 'Schweizer Nährwertdatenbank, BLV',
				barcode: '7610000000000'
			})
		).toBe(false);
		expect(isSwissCandidate({ ...egg, brand: '  ' })).toBe(true);
		expect(isSwissCandidate({ ...egg, brand: 'Schweizer Nährwertdatenbank, BLV' })).toBe(true);
		expect(isSwissCandidate({ ...egg, brand: 'Migros Bio' })).toBe(false);
		expect(isSwissCandidate({ ...egg, servingUnit: 'ml' })).toBe(false);
		expect(isSwissCandidate({ ...egg, servingUnit: 'tbsp' })).toBe(false);
		expect(isSwissCandidate({ ...egg, servingSize: 0 })).toBe(false);
		expect(isSwissCandidate({ ...egg, servingUnit: 'oz', servingSize: 2 })).toBe(true);
	});
});

describe('pickSwissMatch', () => {
	test('prefers the raw food for a name that does not say how it is prepared', () => {
		expect(pickSwissMatch(egg, [BOILED, YOLK, RAW])).toBe(RAW);
	});

	test('an exact name wins over a longer one', () => {
		const exact = record(5, 'Hühnerei');
		expect(pickSwissMatch(egg, [RAW, exact])).toBe(exact);
	});

	test('a name that says the preparation picks that preparation', () => {
		const boiled = { ...egg, name: 'Hühnerei, ganz, festgekocht', calories: 90, fat: 5.9 };
		expect(pickSwissMatch(boiled, [RAW, BOILED])).toBe(BOILED);
	});

	test('near-identical spellings count, other foods do not', () => {
		expect(pickSwissMatch({ ...egg, name: 'Huehnerei' }, [RAW])).toBe(RAW);
		expect(pickSwissMatch({ ...egg, name: 'Ei' }, [RAW])).toBeNull();
		expect(pickSwissMatch({ ...egg, name: 'Hühnerei, ganz, roh, Bio' }, [RAW])).toBeNull();
		expect(pickSwissMatch({ ...egg, name: ' , ' }, [RAW])).toBeNull();
	});

	test('never matches a branded or packaged food, and never a record that is not generic', () => {
		expect(pickSwissMatch({ ...egg, brand: 'Migros' }, [RAW])).toBeNull();
		expect(pickSwissMatch({ ...egg, barcode: '7610000000000' }, [RAW])).toBeNull();
		expect(pickSwissMatch(egg, [record(290, 'Hühnerei, ganz, roh', {}, false)])).toBeNull();
	});

	test('vetoes a record whose energy or macros disagree with the food', () => {
		expect(pickSwissMatch({ ...egg, calories: 300 }, [RAW])).toBeNull();
		expect(pickSwissMatch({ ...egg, fat: 20 }, [RAW])).toBeNull();
		expect(
			pickSwissMatch(egg, [record(290, 'Hühnerei, ganz, roh', { calories: null })])
		).toBeNull();
	});

	test('two equally good records mean no match', () => {
		const other = record(291, 'Hühnerei, roh, ganz');
		expect(pickSwissMatch(egg, [RAW, other])).toBeNull();
	});

	test('scales the comparison to the serving, also in ounces', () => {
		expect(
			pickSwissMatch(
				{ ...egg, servingSize: 100, calories: 140, protein: 12.6, carbs: 0.3, fat: 9.8 },
				[RAW]
			)
		).toBe(RAW);
		expect(
			pickSwissMatch(
				{
					...egg,
					servingUnit: 'oz',
					servingSize: 1,
					calories: 39.7,
					protein: 3.57,
					carbs: 0.09,
					fat: 2.78
				},
				[RAW]
			)
		).toBe(RAW);
	});
});

describe('swissNameCandidates', () => {
	test('keeps the generic matches whose name could be the food, best first', () => {
		const hits = [
			{ name: 'Hühnereigelb, roh (Eidotter)', generic: true },
			{ name: 'Hühnerei, ganz, festgekocht', generic: true },
			{ name: 'Hühnerei, ganz, roh', generic: true },
			{ name: 'Hühnerei, ganz, roh', generic: false },
			{ name: 'Wachtelei', generic: true }
		];
		expect(swissNameCandidates('Hühnerei', hits).map((hit) => hit.name)).toEqual([
			'Hühnerei, ganz, roh',
			'Hühnerei, ganz, festgekocht'
		]);
	});
});

describe('mergeSwissNutrients', () => {
	test('fills only what the food lacks, scaled to its serving, keeping zeros', () => {
		const record290 = record(290, 'Hühnerei, ganz, roh', {
			vitaminB12: 1.31,
			vitaminC: 0,
			iodine: 39,
			sodium: 150,
			iron: null
		});
		expect(
			mergeSwissNutrients(
				{ sodium: 80, iodine: null, vitaminC: undefined, name: 'x' },
				record290,
				0.6
			)
		).toEqual({ vitaminB12: 0.786, vitaminC: 0, iodine: 23.4 });
	});

	test('never touches energy or macros and ignores unusable values', () => {
		const odd = record(1, 'X', { vitaminB12: -1, vitaminD: Number.NaN });
		expect(mergeSwissNutrients({}, odd, 1)).toEqual({});
		expect(mergeSwissNutrients({ calories: null }, odd, 1)).not.toHaveProperty('calories');
	});
});
