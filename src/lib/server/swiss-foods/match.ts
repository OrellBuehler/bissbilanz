import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import type { ServingUnit } from '$lib/units';
import { SIMILAR_NAME_THRESHOLD, normalize, similarity } from '$lib/server/food-duplicates';
import { compareWithRecord, fdcServingScale } from '$lib/server/fooddata-central';
import type { StoredSwissFood } from './store';
import { isSwissSourceName } from './index';

export type SwissMatchFood = {
	name: string;
	brand: string | null;
	barcode: string | null;
	servingSize: number;
	servingUnit: ServingUnit;
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
};

const RAW_WORDS = new Set(['roh', 'raw']);

/** The factor from per 100 g to the food's serving; null for a serving not given by weight. */
export const swissServingScale = (food: Pick<SwissMatchFood, 'servingSize' | 'servingUnit'>) =>
	fdcServingScale(food.servingSize, food.servingUnit);

/**
 * Only a generic food can take values from the Swiss database: one without a
 * barcode, without a brand (or with the database itself as its source) and
 * with a serving by weight. A packaged or branded product keeps its own label
 * values; Open Food Facts is its source.
 */
export const isSwissCandidate = (food: SwissMatchFood) =>
	!food.barcode?.trim() &&
	(!food.brand?.trim() || isSwissSourceName(food.brand)) &&
	swissServingScale(food) !== null;

const segments = (name: string) =>
	normalize(name)
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);

type Scored<T> = { item: T; exact: boolean; raw: boolean; extra: number };

function scoreName<T extends { name: string }>(name: string, item: T): Scored<T> | null {
	const own = segments(name);
	const theirs = segments(item.name);
	if (own.length === 0 || own.length > theirs.length) return null;
	const sameStart = own.every(
		(part, i) => part === theirs[i] || similarity(part, theirs[i]!) >= SIMILAR_NAME_THRESHOLD
	);
	if (!sameStart) return null;
	const extra = theirs.slice(own.length);
	return {
		item,
		exact: extra.length === 0 && own.every((part, i) => part === theirs[i]),
		raw: extra.some((part) => part.split(/\s+/).some((word) => RAW_WORDS.has(word))),
		extra: extra.length
	};
}

const compare = <T>(a: Scored<T>, b: Scored<T>) =>
	Number(b.exact) - Number(a.exact) || Number(b.raw) - Number(a.raw) || a.extra - b.extra;

const byName = <T extends { name: string; generic: boolean }>(name: string, items: T[]) =>
	items
		.filter((item) => item.generic)
		.map((item) => scoreName(name, item))
		.filter((scored): scored is Scored<T> => scored !== null)
		.sort(compare);

/**
 * The generic search matches whose name could be this food's, best first:
 * the ones worth loading before `pickSwissMatch` decides.
 */
export const swissNameCandidates = <T extends { name: string; generic: boolean }>(
	name: string,
	items: T[]
): T[] => byName(name, items).map(({ item }) => item);

/**
 * The Swiss record that is this food, or null when none is a confident match:
 * a generic record whose name is the food's name, or starts with it before a
 * comma ("Hühnerei" for "Hühnerei, ganz, roh"; near-identical spellings count,
 * with the threshold duplicate detection uses), whose energy and macros agree
 * with the food's at its serving (the check FoodData Central records pass
 * before they fill a food), and which is the single best of those: an exact
 * name first, then a raw food for a name that does not say how it is prepared,
 * then the fewest extra words. Two equally good records mean no match.
 */
export function pickSwissMatch(
	food: SwissMatchFood,
	records: StoredSwissFood[]
): StoredSwissFood | null {
	if (!isSwissCandidate(food)) return null;
	const scale = swissServingScale(food)!;
	const passing = byName(food.name, records).filter(({ item }) => {
		const n = item.nutrients;
		const per100g = {
			calories: n.calories ?? null,
			protein: n.protein ?? null,
			carbs: n.carbs ?? null,
			fat: n.fat ?? null,
			fiber: n.fiber ?? null
		};
		return per100g.calories !== null && compareWithRecord({ per100g }, food, scale).matches;
	});
	const [best, second] = passing;
	if (!best) return null;
	if (second && compare(best, second) === 0) return null;
	return best.item;
}

const round = (value: number) => Math.round(value * 10000) / 10000;

const isEmpty = (value: unknown) =>
	value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

/**
 * The nutrients the food does not have yet, from the record scaled to its
 * serving. Nothing the food has is replaced, and names, servings, energy and
 * macros are never touched. A 0 is kept: in this database it is a measured or
 * logical zero, or traces.
 */
export function mergeSwissNutrients(
	food: Record<string, unknown>,
	record: StoredSwissFood,
	scale: number
): Record<string, number> {
	const patch: Record<string, number> = {};
	for (const key of ALL_NUTRIENT_KEYS) {
		if (!isEmpty(food[key])) continue;
		const value = record.nutrients[key];
		if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue;
		patch[key] = round(value * scale);
	}
	return patch;
}
