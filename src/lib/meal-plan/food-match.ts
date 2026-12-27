import {
	BALANCE_TERMS,
	DEPARTMENTS,
	ORDER_BRANDS,
	PANTRY_STAPLES,
	SHOPPING_GROUPS,
	type FoodTerms
} from './food-groups.generated';
import type { PlanFood, ShoppingPref } from './types';

export type Department = (typeof DEPARTMENTS)[number];

const ORDER_PREFIX = 'order:';
/** The endings a compound may have after its last word: "Kirschtomaten" ends in "tomate". */
const MAX_ENDING = 2;
const SWISS_SOURCES = ['schweizer nährwertdatenbank, blv', 'swiss food composition database, fsvo'];

export const normalizeText = (value: string): string =>
	value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

const words = (name: string): string[] => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const matchesWord = (name: string, tokens: string[], term: string): boolean => {
	if (term.startsWith('=')) return tokens.includes(term.slice(1));
	if (term.includes(' ')) return name.includes(term);
	if (term.length <= 3) return tokens.includes(term);
	return tokens.some((token) => {
		if (token.startsWith(term)) return true;
		const last = token.lastIndexOf(term);
		return last > 0 && token.length - term.length - last <= MAX_ENDING;
	});
};

const matcher = (food: Pick<PlanFood, 'name' | 'labels'>) => {
	const labels = food.labels.map(normalizeText);
	const name = normalizeText(food.name);
	const tokens = words(name);
	return {
		byLabel: (terms: FoodTerms) => terms.labels.some((label) => labels.includes(label)),
		byName: (terms: FoodTerms) => terms.words.some((term) => matchesWord(name, tokens, term))
	};
};

/** The name a food has on the list: a generic food without the "raw" of its database. */
export const shoppingName = (food: Pick<PlanFood, 'name' | 'brand'>): string => {
	const name = food.name.trim();
	if (!food.brand || !SWISS_SOURCES.includes(normalizeText(food.brand))) return name;
	return name.replace(/,\s*(roh|raw)$/i, '');
};

export const nameKey = (name: string): string => `name:${normalizeText(name)}`;
export const brandKey = (brand: string): string => `brand:${normalizeText(brand)}`;

export const orderBrand = (category: string): string | null =>
	category.startsWith(ORDER_PREFIX) ? category.slice(ORDER_PREFIX.length).trim() || null : null;

/** The department a stored category is shown in; an unknown one is `other`. */
export const knownCategory = (category: string): string =>
	orderBrand(category) || (DEPARTMENTS as readonly string[]).includes(category)
		? category
		: 'other';

export const departmentOf = (food: Pick<PlanFood, 'name' | 'labels'>): Department => {
	const { byLabel, byName } = matcher(food);
	const group = SHOPPING_GROUPS.find(byLabel) ?? SHOPPING_GROUPS.find(byName);
	return (group?.department ?? 'other') as Department;
};

export const isPantryStaple = (food: Pick<PlanFood, 'name' | 'labels'>): boolean => {
	const { byLabel, byName } = matcher(food);
	return byLabel(PANTRY_STAPLES) || byName(PANTRY_STAPLES);
};

/** What the user taught the list comes first: about the food, then about its brand. */
export const shoppingCategory = (food: PlanFood, prefs: Map<string, ShoppingPref>): string => {
	const taught = prefs.get(nameKey(shoppingName(food)))?.category;
	if (taught) return taught;
	if (food.brand) {
		const ofBrand = prefs.get(brandKey(food.brand))?.category;
		if (ofBrand) return ofBrand;
		const brand = normalizeText(food.brand);
		if (ORDER_BRANDS.includes(brand)) return `${ORDER_PREFIX}${brand}`;
	}
	return departmentOf(food);
};

export type BalanceTerm = keyof typeof BALANCE_TERMS;

/** Whether a food counts for a group of the Swiss food guide, or is a ready meal (`dish`). */
export const countsAs = (food: Pick<PlanFood, 'name' | 'labels'>, group: BalanceTerm): boolean => {
	const { byLabel, byName } = matcher(food);
	const { not, ...terms } = BALANCE_TERMS[group];
	return (byLabel(terms) || byName(terms)) && !byLabel(not) && !byName(not);
};
