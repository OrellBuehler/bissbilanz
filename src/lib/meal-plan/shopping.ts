import { convertQuantityForMacros, unitDimension, type ServingUnit } from '$lib/units';
import { DEPARTMENTS } from './food-groups.generated';
import {
	brandKey,
	isPantryStaple,
	knownCategory,
	nameKey,
	normalizeText,
	orderBrand,
	shoppingCategory,
	shoppingName
} from './food-match';
import { eatenServings, leftoverRest } from './plan';
import type {
	PlanFood,
	PlannedMeal,
	PlanRecipe,
	ShoppingItem,
	ShoppingNeed,
	ShoppingPref,
	ShoppingUse
} from './types';

export type ShoppingInput = {
	from: string;
	to: string;
	/** The planned meals of the period, and the ones that eat their leftovers. */
	meals: PlannedMeal[];
	foods: PlanFood[];
	recipes: PlanRecipe[];
	prefs: ShoppingPref[];
};

export type CookingRow = {
	mealId: string;
	recipeId: string;
	name: string;
	cooked: number;
	eaten: { date: string; mealType: string; servings: number }[];
	rest: number;
};

const EPSILON = 1e-6;
const roundTenth = (value: number) => Math.round(value * 10) / 10;
const roundUp = (value: number) => Math.ceil(value - EPSILON);

const cooksIn = ({ from, to, meals }: Pick<ShoppingInput, 'from' | 'to' | 'meals'>) =>
	meals.filter(
		(meal) => meal.date >= from && meal.date <= to && !meal.logged && meal.leftoverOfId === null
	);

const cookedOf = (meals: PlannedMeal[], cook: PlannedMeal): number =>
	Math.max(cook.cookedServings ?? 0, eatenServings(meals, cook));

/** The recipes cooked in a period, with who eats what of them. */
export const cookingRows = (input: Pick<ShoppingInput, 'from' | 'to' | 'meals'>): CookingRow[] =>
	cooksIn(input).flatMap((cook) =>
		cook.recipeId === null
			? []
			: [
					{
						mealId: cook.id,
						recipeId: cook.recipeId,
						name: cook.name,
						cooked: cookedOf(input.meals, cook),
						eaten: input.meals
							.filter((meal) => meal.id === cook.id || meal.leftoverOfId === cook.id)
							.map((meal) => ({
								date: meal.date,
								mealType: meal.mealType,
								servings: meal.servings * meal.people
							})),
						rest: leftoverRest(input.meals, cook)
					}
				]
	);

type Piece = { food: PlanFood; use: ShoppingUse; unit: 'g' | 'ml'; perPiece: boolean };

const baseUnit = (unit: string): 'g' | 'ml' =>
	unitDimension(unit as ServingUnit) === 'mass' ? 'g' : 'ml';

const pieces = (input: ShoppingInput): Piece[] => {
	const foods = new Map(input.foods.map((food) => [food.id, food]));
	const recipes = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
	return cooksIn(input).flatMap((cook): Piece[] => {
		const servings = cookedOf(input.meals, cook);
		const use = { date: cook.date, mealType: cook.mealType };
		const food = cook.foodId === null ? undefined : foods.get(cook.foodId);
		if (food) {
			const unit = baseUnit(food.servingUnit);
			const size = convertQuantityForMacros(
				food.servingSize,
				food.servingUnit as ServingUnit,
				unit
			);
			// A food kept per 100 g or per gram has no pack or piece to count.
			const perPiece = size !== 100 && size !== 1 && Number.isInteger(servings);
			return [
				{
					food,
					unit,
					perPiece,
					use: {
						...use,
						name: null,
						amount: roundTenth(servings * size) || null,
						count: perPiece ? servings : null
					}
				}
			];
		}
		const recipe = cook.recipeId === null ? undefined : recipes.get(cook.recipeId);
		if (!recipe || !(recipe.totalServings > 0)) return [];
		return recipe.ingredients.flatMap((ingredient) => {
			const ofFood = foods.get(ingredient.foodId);
			if (!ofFood) return [];
			const unit = baseUnit(ingredient.servingUnit);
			const amount =
				(convertQuantityForMacros(
					ingredient.quantity,
					ingredient.servingUnit as ServingUnit,
					unit
				) *
					servings) /
				recipe.totalServings;
			return [
				{
					food: ofFood,
					unit,
					perPiece: false,
					use: { ...use, name: recipe.name, amount: roundTenth(amount) || null, count: null }
				}
			];
		});
	});
};

const pieceSize = (use: ShoppingUse): number | null =>
	use.count && use.amount ? roundTenth(use.amount / use.count) : null;

/** Totals of the uses: a count only while every use counts the same size. */
const totals = (uses: ShoppingUse[]): { amount: number | null; count: number | null } => {
	const sizes = new Set(uses.map(pieceSize));
	const counted = sizes.size === 1 && !sizes.has(null);
	const amount = uses.reduce((total, use) => total + (use.amount ?? 0), 0);
	return {
		amount: amount > 0 ? roundUp(amount) : null,
		count: counted ? uses.reduce((total, use) => total + (use.count ?? 0), 0) : null
	};
};

const sameUse = (a: ShoppingUse, b: ShoppingUse) =>
	a.date === b.date && a.mealType === b.mealType && a.name === b.name;

const sameItem = (a: ShoppingItem, b: ShoppingItem) =>
	a.name === b.name &&
	a.amount === b.amount &&
	a.count === b.count &&
	a.uses.length === b.uses.length &&
	a.uses.every((use, index) => {
		const other = b.uses[index];
		return sameUse(use, other) && use.amount === other.amount && use.count === other.count;
	});

const mergeKey = (item: Pick<ShoppingItem, 'key' | 'unit' | 'category'>) =>
	`${item.key}|${item.unit ?? ''}|${item.category}`;

/** Everything a period's plan needs, one row per food name, unit and department. */
export const shoppingNeeds = (input: ShoppingInput): ShoppingNeed[] => {
	const prefs = new Map(input.prefs.map((pref) => [pref.key, pref]));
	const needs = new Map<string, ShoppingNeed>();
	for (const { food, unit, use } of pieces(input)) {
		const name = shoppingName(food);
		const pref = prefs.get(nameKey(name));
		const category = shoppingCategory(food, prefs);
		const key = normalizeText(name);
		const id = mergeKey({ key, unit, category });
		// Only an ingredient is a staple by itself: a food planned as such is the meal.
		const staple = pref?.pantry != null || (use.name !== null && isPantryStaple(food));
		const need = needs.get(id) ?? {
			key,
			name: pref?.name ?? name,
			category,
			unit,
			amount: null,
			count: null,
			uses: [],
			staple,
			pantry: pref?.pantry ?? staple
		};
		if (!staple) {
			need.staple = false;
			need.pantry = false;
		}
		const known = need.uses.find((other) => sameUse(other, use));
		if (known && pieceSize(known) === pieceSize(use)) {
			known.amount = roundTenth((known.amount ?? 0) + (use.amount ?? 0)) || null;
			known.count = known.count === null ? null : known.count + (use.count ?? 0);
		} else {
			need.uses.push({ ...use });
		}
		needs.set(id, need);
	}
	return [...needs.values()].map((need) => ({ ...need, ...totals(need.uses) }));
};

export type ShoppingChanges = {
	create: ShoppingItem[];
	/** Only items that differ from what they were. */
	update: ShoppingItem[];
	remove: string[];
	/** How many items of the plan are open afterwards. */
	open: number;
};

/**
 * What to change so the list holds what the plan needs in a period. The user's own
 * items and ticked ones stay; what was ticked for a meal is not asked for again.
 * Needs of days outside the period stay too, until they are over. Rows for the same
 * thing (two devices built the list offline) become one.
 */
export const rebuildShoppingList = (
	input: ShoppingInput & { today: string; items: ShoppingItem[]; ids: string[] }
): ShoppingChanges => {
	const { from, to, today, items } = input;
	const planned = items.filter((item) => item.fromPlan);
	const ticked = planned.filter((item) => item.checked);
	const unticked = planned.filter((item) => !item.checked);
	const open = new Map([...unticked].reverse().map((item) => [mergeKey(item), item]));
	const isOver = (use: ShoppingUse) => use.date < today && use.date < from;

	const wanted = new Map<string, Omit<ShoppingItem, 'id'>>();
	const add = (item: Omit<ShoppingItem, 'id'>, uses: ShoppingUse[]) => {
		if (uses.length === 0) return;
		const id = mergeKey(item);
		const known = wanted.get(id);
		wanted.set(id, { ...(known ?? item), uses: [...(known?.uses ?? []), ...uses] });
	};

	for (const need of shoppingNeeds(input)) {
		if (need.pantry) continue;
		const bought = ticked
			.filter((item) => item.key === need.key && item.unit === need.unit)
			.flatMap((item) => item.uses);
		const { staple: _staple, pantry: _pantry, ...item } = need;
		add(
			{ ...item, fromPlan: true, checked: false },
			need.uses.flatMap((use) => {
				const had = bought.filter((other) => sameUse(other, use));
				const amount = roundTenth(
					(use.amount ?? 0) - had.reduce((total, other) => total + (other.amount ?? 0), 0)
				);
				if (had.length === 0) return [use];
				if (amount <= 0) return [];
				const size = pieceSize(use);
				const count = size === null ? null : roundTenth(amount / size);
				return [{ ...use, amount, count: Number.isInteger(count) ? count : null }];
			})
		);
	}
	for (const item of unticked) {
		const { id: _id, ...rest } = item;
		const known = wanted.get(mergeKey(item))?.uses ?? [];
		add(
			rest,
			item.uses.filter(
				(use) =>
					(use.date < from || use.date > to) &&
					!isOver(use) &&
					!known.some((other) => sameUse(other, use))
			)
		);
	}

	const changes: ShoppingChanges = { create: [], update: [], remove: [], open: wanted.size };
	for (const [key, item] of wanted) {
		const uses = [...item.uses].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
		const next = { ...item, uses, ...totals(uses) };
		const current = open.get(key);
		if (!current) {
			changes.create.push({ ...next, id: input.ids[changes.create.length] });
		} else if (!sameItem(current, { ...next, id: current.id })) {
			changes.update.push({ ...next, id: current.id });
		}
	}
	changes.remove = planned
		.filter((item) =>
			item.checked
				? item.uses.every(isOver)
				: !wanted.has(mergeKey(item)) || open.get(mergeKey(item)) !== item
		)
		.map((item) => item.id);
	return changes;
};

export type ShoppingGroup = { category: string; items: ShoppingItem[] };

/** The list by department: orders first, then the way through the shop. */
export const groupShoppingItems = (items: ShoppingItem[]): ShoppingGroup[] => {
	const groups = new Map<string, ShoppingItem[]>();
	for (const item of items) {
		const category = knownCategory(item.category);
		groups.set(category, [...(groups.get(category) ?? []), item]);
	}
	const rank = (category: string) =>
		orderBrand(category) ? -1 : (DEPARTMENTS as readonly string[]).indexOf(category);
	return [...groups]
		.map(([category, ofGroup]) => ({ category, items: ofGroup }))
		.sort((a, b) => rank(a.category) - rank(b.category) || (a.category < b.category ? -1 : 1));
};

export type AmountParts = {
	/** Shown as "2 ×". */
	count: number | null;
	value: number | null;
	unit: 'g' | 'kg' | 'ml' | 'l' | null;
};

/** How an amount is written: "2 × 450 g", "2 ×", "700 g", "1.2 kg". */
export const shoppingAmount = (
	item: Pick<ShoppingItem, 'amount' | 'unit' | 'count'>
): AmountParts => {
	const { amount, unit, count } = item;
	if (amount === null || unit === null) return { count, value: null, unit: null };
	const single = count ? amount / count : amount;
	if (single < 1000) return { count, value: roundUp(single), unit };
	return { count, value: roundUp(single / 100) / 10, unit: unit === 'g' ? 'kg' : 'l' };
};

const UNITS: Record<string, { unit: 'g' | 'ml'; factor: number }> = {
	g: { unit: 'g', factor: 1 },
	kg: { unit: 'g', factor: 1000 },
	ml: { unit: 'ml', factor: 1 },
	dl: { unit: 'ml', factor: 100 },
	l: { unit: 'ml', factor: 1000 }
};

/** Reads "500 g Mehl", "2 Zitronen" or "3x Milch" from the add field. */
export const parseShoppingText = (
	text: string
): Pick<ShoppingItem, 'name' | 'amount' | 'unit' | 'count'> | null => {
	const input = text.trim().replace(/\s+/g, ' ');
	if (!input) return null;
	const match = /^(\d{1,4}(?:[.,]\d{1,2})?) ?(?:(kg|g|ml|dl|l)(?= )|[x×](?= ))? ?(\S.*)$/i.exec(
		input
	);
	const quantity = match ? Number(match[1].replace(',', '.')) : 0;
	const separated = match && (match[2] || /^[\d.,]+ ?[x×]? /i.test(input));
	if (!match || !separated || !(quantity > 0)) {
		return { name: input, amount: null, unit: null, count: null };
	}
	const unit = match[2] ? UNITS[match[2].toLowerCase()] : null;
	return unit
		? { name: match[3], amount: roundUp(quantity * unit.factor), unit: unit.unit, count: null }
		: { name: match[3], amount: null, unit: null, count: quantity };
};

/** An item the user types in; what the list knows about the name decides its department. */
export const ownShoppingItem = (
	text: string,
	id: string,
	prefs: ShoppingPref[]
): ShoppingItem | null => {
	const parsed = parseShoppingText(text);
	if (!parsed) return null;
	const food = { id: '', brand: null, labels: [], servingSize: 1, servingUnit: 'g', ...parsed };
	return {
		id,
		...parsed,
		key: normalizeText(parsed.name),
		category: shoppingCategory(food, new Map(prefs.map((pref) => [pref.key, pref]))),
		fromPlan: false,
		uses: [],
		checked: false
	};
};

export { brandKey, nameKey };
