import { ALL_NUTRIENT_KEYS, NUTRIENT_BY_KEY } from '$lib/nutrients';

/**
 * A supplement's ingredient is a name and a dose as text ("Magnesium", "400 mg"). Read as a
 * nutrient amount, that is what the nutrient insights count.
 */

/** Names, English and German, that mean the nutrient itself: a salt or an oil weighs more than what it carries. */
const NAMES: Record<string, string[]> = {
	omega3: [
		'omega3',
		'omega3 fatty acids',
		'omega3 fettsäuren',
		'epa',
		'dha',
		'epa dha',
		'dha epa',
		'omega3 epa dha',
		'omega3 dha epa'
	],
	omega6: ['omega6', 'omega6 fatty acids', 'omega6 fettsäuren'],
	sodium: ['sodium', 'natrium'],
	potassium: ['potassium', 'kalium'],
	calcium: ['calcium', 'kalzium'],
	iron: ['iron', 'eisen'],
	magnesium: ['magnesium'],
	phosphorus: ['phosphorus', 'phosphor'],
	zinc: ['zinc', 'zink'],
	copper: ['copper', 'kupfer'],
	manganese: ['manganese', 'mangan'],
	selenium: ['selenium', 'selen'],
	iodine: ['iodine', 'iod', 'jod'],
	fluoride: ['fluoride', 'fluorid'],
	chromium: ['chromium', 'chrom'],
	molybdenum: ['molybdenum', 'molybdän'],
	chloride: ['chloride', 'chlorid'],
	vitaminA: ['vitamin a', 'retinol'],
	vitaminC: ['vitamin c', 'ascorbic acid', 'ascorbinsäure'],
	vitaminD: ['vitamin d', 'vitamin d2', 'vitamin d3', 'd3', 'cholecalciferol', 'colecalciferol'],
	vitaminE: ['vitamin e'],
	vitaminK: ['vitamin k', 'vitamin k1', 'vitamin k2', 'vitamin k2 mk7', 'k1', 'k2', 'k2 mk7'],
	vitaminB1: ['vitamin b1', 'b1', 'thiamin', 'thiamine'],
	vitaminB2: ['vitamin b2', 'b2', 'riboflavin'],
	vitaminB3: ['vitamin b3', 'b3', 'niacin', 'niacinamide', 'nicotinamide', 'nicotinamid'],
	vitaminB5: ['vitamin b5', 'b5', 'pantothenic acid', 'pantothensäure'],
	vitaminB6: ['vitamin b6', 'b6', 'pyridoxine', 'pyridoxin'],
	vitaminB7: ['vitamin b7', 'b7', 'biotin'],
	vitaminB9: ['vitamin b9', 'b9', 'folate', 'folat', 'folic acid', 'folsäure'],
	vitaminB12: ['vitamin b12', 'b12', 'cobalamin', 'methylcobalamin', 'cyanocobalamin'],
	caffeine: ['caffeine', 'koffein', 'coffein']
};

const KEY_BY_NAME = new Map(
	Object.entries(NAMES).flatMap(([key, names]) => names.map((name) => [name, key] as const))
);

const MILLIGRAMS: Record<string, number> = { g: 1000, mg: 1, µg: 0.001 };

/** Micrograms per international unit. Vitamin E is left out: its unit depends on the form. */
const MICROGRAMS_PER_IU: Record<string, number> = { vitaminA: 0.3, vitaminD: 0.025 };

const AMOUNT = /(\d[\d.,'’]*)\s*(mg|mcg|ug|µg|μg|g|iu|ie|i\.\s?u\.|i\.\s?e\.)(?![\p{L}\p{N}])/giu;
/** A dose is a few words; a longer text is a product's ingredient list. */
const MAX_DOSE_LENGTH = 200;
const MULTIPLIED = /\d\s*[x×*]\s*\d/i;
const THOUSANDS = /^\d{1,3}(?:[.,]\d{3})+$/;

/** The nutrient an ingredient is named after, or null for anything else. */
export function supplementNutrientKey(name: string): string | null {
	const normalized = name
		.toLowerCase()
		.replace(/\(.*?\)/g, ' ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/(\p{L}) (?=\d)/gu, '$1')
		.trim();
	return KEY_BY_NAME.get(normalized) ?? null;
}

/** A comma or point before exactly three digits reads as either sign, so the number is refused. */
function parseAmount(text: string): number | null {
	const digits = text.replace(/['’]/g, '').replace(/[.,]+$/, '');
	if (THOUSANDS.test(digits) && !digits.startsWith('0')) return null;
	const amount = Number(digits.replace(',', '.'));
	return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function convert(amount: number, unit: string, key: string): number | null {
	const target = MILLIGRAMS[NUTRIENT_BY_KEY.get(key)!.unit];
	const symbol = unit.toLowerCase().replace(/[.\s]/g, '');
	if (symbol === 'iu' || symbol === 'ie') {
		const micrograms = MICROGRAMS_PER_IU[key];
		return micrograms === undefined ? null : (amount * micrograms * MILLIGRAMS['µg']) / target;
	}
	return (amount * (MILLIGRAMS[symbol] ?? MILLIGRAMS['µg'])) / target;
}

/**
 * The amount of a nutrient an ingredient brings, in that nutrient's unit, or null when the name is
 * not a nutrient's or the dose does not say (capsules, drops, two amounts that differ).
 */
export function supplementNutrients(
	name: string,
	dose: string | null | undefined
): Record<string, number> | null {
	const key = supplementNutrientKey(name);
	if (!key || !dose || dose.length > MAX_DOSE_LENGTH || MULTIPLIED.test(dose)) return null;
	const amounts = [...dose.matchAll(AMOUNT)].map(([, number, unit]) => {
		const amount = parseAmount(number);
		return amount === null ? null : convert(amount, unit, key);
	});
	const [first] = amounts;
	if (first === undefined || first === null) return null;
	const agree = amounts.every(
		(amount) => amount !== null && Math.abs(amount - first) <= first / 20
	);
	return agree ? { [key]: Number(first.toPrecision(6)) } : null;
}

const MACRO_KEYS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const;

/** Whether a backing food says what it contains: a macro above zero or any nutrient value. */
export const statesNutrition = (food: Record<string, unknown>): boolean =>
	MACRO_KEYS.some((key) => Number(food[key] ?? 0) > 0) ||
	ALL_NUTRIENT_KEYS.some((key) => (food[key] ?? null) !== null);

const doseOf = (text: string | null | undefined): string => {
	const trimmed = (text ?? '').trim().toLowerCase();
	if (trimmed.length > MAX_DOSE_LENGTH) return trimmed;
	const match = /^([\d.,]+)\s*(\S+)$/.exec(trimmed);
	const amount = match && Number(match[1].replace(',', '.'));
	return amount ? `${amount} ${match[2]}` : trimmed;
};

type Ingredient = { name: string; ingredientsText?: string | null };

/** Whether two ingredients have the same name and dose; "450.0 mg" is "450 mg". */
export const isSameIngredient = (a: Ingredient, b: Ingredient): boolean =>
	a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
	doseOf(a.ingredientsText) === doseOf(b.ingredientsText);
