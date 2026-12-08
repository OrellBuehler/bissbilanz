import { z } from 'zod';
import { ALL_NUTRIENTS, type NutrientDef } from '$lib/nutrients';
import { convertNutrientAmount } from '$lib/server/fooddata-central';
import type { SwissSearchHit } from '$lib/server/schema';

/**
 * Component codes of the Swiss Food Composition Database (`component.code` in
 * `food/{DBID}`) for the app's nutrient keys. Same columns and semantics as the
 * crawler's xlsx mapping (`crawler/adapters/blv/normalize-blv.ts`); both are
 * pinned by `tests/fixtures/swiss-foods/nutrient-map.json`.
 */
export const SWISS_NUTRIENT_CODES: Record<string, string> = {
	saturatedFat: 'FASAT',
	monounsaturatedFat: 'FAMS',
	polyunsaturatedFat: 'FAPU',
	cholesterol: 'CHORL',
	sugar: 'SUGAR',
	starch: 'STARCH',
	salt: 'NACL',
	alcohol: 'ALC',
	water: 'WATER',
	// Vitamin A as retinol activity equivalents (RAE), not RE.
	vitaminA: 'VITARAE',
	vitaminB1: 'THIA',
	vitaminB2: 'RIBF',
	vitaminB6: 'VITB6',
	vitaminB12: 'VITB12',
	// Niacin itself, not niacin equivalents (NIAEQ).
	vitaminB3: 'NIA',
	vitaminB9: 'FOL',
	vitaminB5: 'PANTAC',
	vitaminC: 'VITC',
	vitaminD: 'VITD',
	vitaminE: 'VITE',
	potassium: 'K',
	sodium: 'NA',
	chloride: 'CLD',
	calcium: 'CA',
	magnesium: 'MG',
	phosphorus: 'P',
	iron: 'FE',
	iodine: 'ID',
	zinc: 'ZN',
	selenium: 'SE'
};

export const SWISS_MACRO_CODES = {
	calories: 'ENERCC',
	protein: 'PROT625',
	carbs: 'CHO',
	fat: 'FAT',
	fiber: 'FIBT'
} as const;

export const SWISS_KJ_CODE = 'ENERCJ';
/** Omega-3 is alpha-linolenic acid plus EPA plus DHA; omega-6 is linoleic acid. */
export const SWISS_OMEGA3_CODES = ['F18:3CN3', 'F20:5CN3', 'F22:6CN3'] as const;
export const SWISS_OMEGA6_CODE = 'F18:2CN6';

/** The extended nutrients a Swiss record can fill in. */
export const SWISS_EXTENDED_KEYS = [...Object.keys(SWISS_NUTRIENT_CODES), 'omega3', 'omega6'];

const KJ_PER_KCAL = 4.184;

/**
 * Value type codes (EuroFIR) that stand for "less than x" and for traces. The
 * published tables print them as "<x" and "Sp." ("tr."); like the crawler, both
 * count as 0. A component the record does not list, or one without a value and
 * any other code, is unknown ("k.A.").
 */
const BELOW_LIMIT_CODES = new Set(['LT', 'BL', 'BLX']);
const TRACE_CODES = new Set(['TR', 'BQ']);

const UNIT_BY_KEY = new Map<string, NutrientDef['unit']>(ALL_NUTRIENTS.map((n) => [n.key, n.unit]));

const valueSchema = z.object({
	value: z.number().nullish(),
	valueTypeCode: z.string().nullish(),
	component: z.object({ code: z.string() }),
	unit: z.object({ code: z.string() }).nullish()
});

export const swissDetailSchema = z.object({
	id: z.number().int(),
	foodid: z.number().int(),
	name: z.string().min(1),
	isgeneric: z.boolean().nullish(),
	categories: z
		.array(z.object({ name: z.string() }))
		.nullish()
		.catch(null),
	values: z.array(z.unknown()).nullish()
});

export const swissListSchema = z.array(z.unknown());

export const swissListRowSchema = z.object({
	id: z.number().int(),
	foodid: z.number().int(),
	foodName: z.string().trim().min(1),
	generic: z.boolean().nullish(),
	categoryNames: z.string().nullish().catch(null)
});

export type SwissDetail = z.infer<typeof swissDetailSchema>;

type SwissValue = { amount: number | null; unit: string | null; known: boolean };

const round = (value: number, places: number) => {
	const factor = 10 ** places;
	return Math.round(value * factor) / factor;
};

/** One value of a record: a number, 0 for "<x" and traces, or unknown. */
export function parseSwissValue(row: z.infer<typeof valueSchema>): SwissValue {
	const code = (row.valueTypeCode ?? '').trim().toUpperCase();
	const unit = row.unit?.code ?? null;
	if (BELOW_LIMIT_CODES.has(code) || TRACE_CODES.has(code)) return { amount: 0, unit, known: true };
	const value = row.value;
	if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
		return { amount: value, unit, known: true };
	}
	return { amount: null, unit, known: false };
}

export type SwissFoodRecord = {
	foodId: number;
	dbid: number;
	name: string;
	category: string | null;
	generic: boolean;
	/** Per 100 g: calories, protein, carbs, fat, fiber and every extended nutrient the record has. */
	nutrients: Record<string, number | null>;
};

function valuesByCode(values: unknown[] | null | undefined): Map<string, SwissValue> {
	const byCode = new Map<string, SwissValue>();
	for (const raw of values ?? []) {
		const row = valueSchema.safeParse(raw);
		if (!row.success) continue;
		const code = row.data.component.code.trim();
		if (!byCode.has(code)) byCode.set(code, parseSwissValue(row.data));
	}
	return byCode;
}

function amountIn(value: SwissValue | undefined, unit: NutrientDef['unit']): number | null {
	if (!value?.known || value.amount === null) return null;
	if (value.amount === 0) return 0;
	return value.unit ? convertNutrientAmount(value.amount, value.unit, unit) : value.amount;
}

/** Maps a `food/{DBID}` record onto the app's nutrient keys, per 100 g. */
export function mapSwissDetail(detail: SwissDetail): SwissFoodRecord {
	const byCode = valuesByCode(detail.values);
	const grams = (code: string) => amountIn(byCode.get(code), 'g');

	let calories = byCode.get(SWISS_MACRO_CODES.calories);
	let kcal = calories?.known ? calories.amount : null;
	if (kcal === null) {
		calories = byCode.get(SWISS_KJ_CODE);
		kcal =
			calories?.known && calories.amount !== null ? round(calories.amount / KJ_PER_KCAL, 3) : null;
	}

	const nutrients: Record<string, number | null> = {
		calories: kcal,
		protein: grams(SWISS_MACRO_CODES.protein),
		carbs: grams(SWISS_MACRO_CODES.carbs),
		fat: grams(SWISS_MACRO_CODES.fat),
		fiber: grams(SWISS_MACRO_CODES.fiber)
	};
	for (const [key, code] of Object.entries(SWISS_NUTRIENT_CODES)) {
		nutrients[key] = amountIn(byCode.get(code), UNIT_BY_KEY.get(key) ?? 'g');
	}
	const omega3 = SWISS_OMEGA3_CODES.map(grams).filter((v): v is number => v !== null);
	nutrients.omega3 =
		omega3.length > 0
			? round(
					omega3.reduce((a, b) => a + b, 0),
					3
				)
			: null;
	nutrients.omega6 = grams(SWISS_OMEGA6_CODE);

	const categories = (detail.categories ?? []).map((c) => c.name.trim()).filter(Boolean);
	return {
		foodId: detail.foodid,
		dbid: detail.id,
		name: detail.name.trim(),
		category: categories.length > 0 ? categories.join('; ') : null,
		generic: detail.isgeneric ?? true,
		nutrients
	};
}

const CORE_KEYS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const;

/** Like the crawler, a food without all five core values cannot become a food in the app. */
export const hasCoreNutrients = (nutrients: Record<string, number | null>) =>
	CORE_KEYS.every((key) => typeof nutrients[key] === 'number');

// % and _ are SQL LIKE wildcards, which a search must not hand to the API; no food name needs them.
export const normalizeSwissQuery = (query: string) =>
	query
		.normalize('NFC')
		.toLowerCase()
		.replace(/[%_]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 100);

/** Whether a normalized query has enough letters or digits to be worth a search. */
export const isSwissQuery = (normalized: string, minLength: number) =>
	(normalized.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= minLength;

const words = (value: string) => value.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * How well a name answers a query. The part before the first comma or
 * parenthesis names the food ("Hühnerei" of "Hühnerei, ganz, roh", "Milch" of
 * "Milch (Durchschnitt)"); the rest describes it. Best first: the name itself,
 * that first part, a word of it, a word of it ending with the query (the head
 * of a compound: "Vollmilch" is milk, "Hühnerei" an egg), a word of it
 * starting with the query ("Milchschokolade" is chocolate), a word anywhere
 * in the name, anywhere in the name, and last a match the name does not show
 * (the API also searches synonyms: "Pfifferling" finds "Eierschwamm"). The API
 * returns matches alphabetically, so this decides which are kept.
 */
export function swissNameRank(query: string, name: string): number {
	const q = normalizeSwissQuery(query);
	const n = normalizeSwissQuery(name);
	if (n === q) return 0;
	const first = (n.split(/[,(]/)[0] ?? '').trim();
	if (first === q) return 1;
	const head = words(first);
	if (head.includes(q)) return 2;
	if (head.some((word) => word.endsWith(q))) return 3;
	if (head.some((word) => word.startsWith(q))) return 4;
	if (words(n).some((word) => word.startsWith(q) || word.endsWith(q))) return 5;
	return n.includes(q) ? 6 : 7;
}

export function rankSwissHits(query: string, hits: SwissSearchHit[]): SwissSearchHit[] {
	return hits
		.map((hit, index) => ({ hit, index, rank: swissNameRank(query, hit.name) }))
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				Number(b.hit.generic) - Number(a.hit.generic) ||
				a.hit.name.length - b.hit.name.length ||
				a.index - b.index
		)
		.map(({ hit }) => hit);
}

export const toSearchHits = (list: z.infer<typeof swissListRowSchema>[]): SwissSearchHit[] =>
	list.map((item) => ({
		foodId: item.foodid,
		dbid: item.id,
		name: item.foodName,
		category: item.categoryNames?.trim() || null,
		generic: item.generic ?? true
	}));
