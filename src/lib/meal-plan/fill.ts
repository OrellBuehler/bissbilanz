import { shiftDate } from '$lib/analytics/date-utils';
import { FISH_PER_WEEK, groupAmounts, MEAT_PER_WEEK, planBalance, planLookup } from './balance';
import { openLeftovers, weekStart } from './plan';
import type {
	BalanceGroup,
	FillCandidate,
	FillPick,
	FillReason,
	FillRules,
	PlanFood,
	PlannedMeal,
	PlannedMealDraft,
	PlanRecipe
} from './types';

export type FillInput = {
	/** A day of the week to fill. */
	date: string;
	/** Days before it are not filled. */
	today: string;
	/** The planned meals of the week and of the days before it whose leftovers may be left. */
	meals: PlannedMeal[];
	candidates: FillCandidate[];
	foods: PlanFood[];
	recipes: PlanRecipe[];
	rules: FillRules;
	calorieGoal: number | null;
	/** 0 for the first suggestion; any other number shuffles it. */
	seed: number;
	/** Dishes swapped away, by slot (`2026-12-29|Dinner`). */
	skip: Record<string, string[]>;
	/** Ids for the picks: one for every slot of `emptySlots`. */
	ids: string[];
};

/** Below this a food is a snack or a side, not a meal. */
const MIN_MEAL_KCAL: Record<string, number> = { Breakfast: 100, Lunch: 250, Dinner: 250 };
/** Meals a leftover or a dish that is only liked is offered for. */
const isMainMeal = (mealType: string) => mealType !== 'Breakfast' && mealType !== 'Snacks';
const RATING_SCORE: Record<number, number> = { 3: 1, 4: 2, 5: 3 };
const USUAL_CAP = 5;
const SHUFFLE = 6;
const WANTED: ('fish' | 'legumes' | 'produce')[] = ['fish', 'legumes', 'produce'];

const round = (value: number, decimals: number) =>
	Math.round(value * 10 ** decimals) / 10 ** decimals;

/** FNV-1a over UTF-16 code units, as a number in [0, 1): the same shuffle on every platform. */
const noise = (text: string): number => {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0) / 2 ** 32;
};

const keyOf = (meal: Pick<PlannedMeal, 'foodId' | 'recipeId'>): string | null =>
	meal.foodId !== null
		? `food:${meal.foodId}`
		: meal.recipeId !== null
			? `recipe:${meal.recipeId}`
			: null;

const asMeal = (pick: FillPick): PlannedMeal => ({
	id: pick.id,
	date: pick.date,
	mealType: pick.mealType,
	foodId: pick.foodId,
	recipeId: pick.recipeId,
	servings: pick.servings,
	people: 1,
	cookedServings: pick.cookedServings,
	leftoverOfId: pick.leftoverOfId,
	quickName: null,
	quickCalories: null,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null,
	name: pick.name,
	calories: pick.calories,
	protein: null,
	carbs: null,
	fat: null,
	fiber: null,
	logged: false
});

/** The empty slots of a week from today on, by day and in the order of the meal types. */
export const emptySlots = (
	meals: PlannedMeal[],
	date: string,
	today: string,
	mealTypes: string[]
): { date: string; mealType: string }[] => {
	const start = weekStart(date);
	const taken = new Set(meals.map((meal) => `${meal.date}|${meal.mealType}`));
	return Array.from({ length: 7 }, (_, offset) => shiftDate(start, offset))
		.filter((day) => day >= today)
		.flatMap((day) => mealTypes.map((mealType) => ({ date: day, mealType })))
		.filter((slot) => !taken.has(`${slot.date}|${slot.mealType}`));
};

/**
 * One dish for every empty slot of the week, from what the user eats: leftovers first,
 * then what is liked, usual for the meal, still missing for a balanced week and close to
 * the calories the day has left. Dishes with one or two stars and sweets are never
 * suggested, and a dish not twice a day. What is cooked is what the picks eat of it. A
 * slot nothing fits stays empty.
 */
export const suggestFill = (input: FillInput): FillPick[] => {
	const { rules, seed } = input;
	const lookup = planLookup(input.foods, input.recipes);
	const totals = new Map(input.recipes.map((recipe) => [recipe.id, recipe.totalServings]));
	const start = weekStart(input.date);
	const end = shiftDate(start, 6);
	const byKey = new Map(input.candidates.map((candidate) => [candidate.key, candidate]));
	const slots = emptySlots(input.meals, input.date, input.today, rules.mealTypes);
	const picks: FillPick[] = [];
	const planned = [...input.meals];

	const add = (pick: Omit<FillPick, 'id'>) => {
		const withId = { ...pick, id: input.ids[picks.length] };
		picks.push(withId);
		planned.push(asMeal(withId));
	};
	const inWeek = () => planned.filter((meal) => meal.date >= start && meal.date <= end);
	const amountsOf = new Map(
		input.candidates.map((candidate) => {
			const id = candidate.key.slice(candidate.key.indexOf(':') + 1);
			const isRecipe = candidate.key.startsWith('recipe:');
			const source = { foodId: isRecipe ? null : id, recipeId: isRecipe ? id : null };
			return [
				candidate.key,
				groupAmounts({ ...source, servings: candidate.servings }, lookup)
			] as const;
		})
	);
	const isSweet = (key: string) => key.startsWith('food:') && (amountsOf.get(key)?.sweets ?? 0) > 0;

	for (const [index, slot] of slots.entries()) {
		const skipped = input.skip[`${slot.date}|${slot.mealType}`] ?? [];
		const balance = planBalance({ ...input, meals: planned }).groups;
		const valueOf = (group: BalanceGroup) => balance.find((row) => row.group === group)?.value ?? 0;
		const isMissing = (group: BalanceGroup) =>
			(balance.find((row) => row.group === group)?.verdict ?? 'below') === 'below';
		const week = inWeek();
		const eaten = (key: string) => week.filter((meal) => keyOf(meal) === key).length;
		const ofDay = planned.filter((meal) => meal.date === slot.date);
		const fits = (key: string) =>
			!ofDay.some((meal) => keyOf(meal) === key) &&
			eaten(key) < rules.maxPerWeek &&
			!skipped.includes(key);

		if (rules.useLeftovers && isMainMeal(slot.mealType)) {
			const leftover = openLeftovers(planned, slot.date)
				.map((rest) => ({ rest, cook: planned.find((meal) => meal.id === rest.mealId)! }))
				.find(({ rest, cook }) => {
					const key = keyOf(cook);
					return (
						key !== null &&
						cook.date < slot.date &&
						isMainMeal(cook.mealType) &&
						rest.servings >= cook.servings &&
						(byKey.get(key)?.rating ?? 3) >= 3 &&
						fits(key)
					);
				});
			if (leftover) {
				const { cook } = leftover;
				const amounts = groupAmounts(cook, lookup);
				const brings = WANTED.filter((group) => isMissing(group) && (amounts?.[group] ?? 0) > 0);
				add({
					...slot,
					foodId: cook.foodId,
					recipeId: cook.recipeId,
					name: cook.name,
					servings: cook.servings,
					cookedServings: null,
					leftoverOfId: cook.id,
					calories: cook.calories,
					rating: byKey.get(keyOf(cook) ?? '')?.rating ?? null,
					reasons: ['leftover', ...brings.slice(0, 1)]
				});
				continue;
			}
		}

		const near = new Set(
			planned
				.filter(
					(meal) => meal.date === shiftDate(slot.date, -1) || meal.date === shiftDate(slot.date, 1)
				)
				.map(keyOf)
		);
		const openToday = slots.slice(index).filter((other) => other.date === slot.date).length;
		const target =
			input.calorieGoal === null
				? null
				: (input.calorieGoal -
						ofDay.reduce((total, meal) => total + (meal.calories ?? 0) * meal.servings, 0)) /
					openToday;

		const ranked = input.candidates
			.filter(
				(candidate) =>
					candidate.servings > 0 &&
					candidate.calories * candidate.servings >= (MIN_MEAL_KCAL[slot.mealType] ?? 1) &&
					(rules.onlyRated
						? (candidate.rating ?? 0) >= 4
						: candidate.rating === null || candidate.rating >= 3) &&
					((candidate.meals[slot.mealType] ?? 0) > 0 ||
						((candidate.rating ?? 0) >= 4 && isMainMeal(slot.mealType))) &&
					!(isMainMeal(slot.mealType) && isSweet(candidate.key)) &&
					fits(candidate.key)
			)
			.map((candidate) => {
				const count = candidate.meals[slot.mealType] ?? 0;
				const kcal = candidate.calories * candidate.servings;
				const amounts = amountsOf.get(candidate.key);
				const brings = WANTED.filter(
					(group) => isMissing(group) && (amounts?.[group] ?? 0) >= (group === 'produce' ? 0.5 : 1)
				);
				const tooMuch =
					((amounts?.meat ?? 0) > 0 && valueOf('meat') >= MEAT_PER_WEEK) ||
					((amounts?.fish ?? 0) > 0 && valueOf('fish') >= FISH_PER_WEEK);
				const off =
					target === null ? 0 : target > 0 ? Math.min(Math.abs(kcal - target) / target, 1) : 1;
				const score =
					(RATING_SCORE[candidate.rating ?? 0] ?? 0) +
					(Math.min(count, USUAL_CAP) / USUAL_CAP) * 2 +
					brings.reduce((total, group) => total + (group === 'produce' ? 1 : 2), 0) -
					(tooMuch ? 4 : 0) -
					off * 2 +
					(seed === 0
						? 0
						: noise(`${seed}|${slot.date}|${slot.mealType}|${candidate.key}`) * SHUFFLE);
				return {
					candidate,
					brings,
					near: near.has(candidate.key),
					score: round(score, 6)
				};
			})
			.sort(
				(a, b) =>
					Number(a.near) - Number(b.near) ||
					b.score - a.score ||
					(a.candidate.key < b.candidate.key ? -1 : 1)
			);
		const best = ranked[0];
		if (!best) continue;

		const { candidate } = best;
		const id = candidate.key.slice(candidate.key.indexOf(':') + 1);
		const isRecipe = candidate.key.startsWith('recipe:');
		const logs = Object.values(candidate.meals).reduce((total, count) => total + count, 0);
		const reasons: FillReason[] = [
			...best.brings.slice(0, 1),
			(candidate.rating ?? 0) >= 4
				? 'rated'
				: candidate.rating === null && logs === 1
					? 'untried'
					: 'usual'
		];
		const batch = Math.min(
			Math.floor(isRecipe ? (totals.get(id) ?? 1) : 1),
			Math.max(1, rules.maxPerWeek - eaten(candidate.key)) * candidate.servings
		);
		add({
			...slot,
			foodId: isRecipe ? null : id,
			recipeId: isRecipe ? id : null,
			name: candidate.name,
			servings: candidate.servings,
			cookedServings: rules.useLeftovers && batch > candidate.servings ? batch : null,
			leftoverOfId: null,
			calories: candidate.calories,
			rating: candidate.rating,
			reasons
		});
	}
	return picks.map((pick) => {
		const leftovers = picks.filter((other) => other.leftoverOfId === pick.id);
		if (leftovers.length === 0) return { ...pick, cookedServings: null };
		const cooked = leftovers.reduce((total, other) => total + other.servings, pick.servings);
		return { ...pick, cookedServings: cooked };
	});
};

/** The planned meals the picks become. */
export const fillDrafts = (picks: FillPick[]): PlannedMealDraft[] =>
	picks.map((pick) => {
		const {
			name: _name,
			calories: _calories,
			protein: _protein,
			carbs: _carbs,
			fat: _fat,
			fiber: _fiber,
			logged: _logged,
			...draft
		} = asMeal(pick);
		return draft;
	});

export type FillPoolItem = {
	key: string;
	name: string;
	calories: number;
	protein: number;
	rating: number | null;
};

export type FillHistoryEntry = {
	/** The food or recipe; null for an estimate, which still counts for its meal's calories. */
	key: string | null;
	date: string;
	mealType: string;
	servings: number;
	/** Of the whole entry. */
	calories: number;
};

/** How many days of the diary say what the user eats at which meal, and how much of it. */
export const FILL_HISTORY_DAYS = 90;
/** An entry with at least this share of a meal's calories is the dish, not a side. */
const DISH_SHARE = 0.6;

/**
 * What the user can be offered: dishes they had lately, at the amount they had most often,
 * and rated ones they never logged. What was only ever a side is no dish.
 */
export const fillCandidates = (
	today: string,
	items: FillPoolItem[],
	history: FillHistoryEntry[]
): FillCandidate[] => {
	const from = shiftDate(today, 1 - FILL_HISTORY_DAYS);
	const recent = history.filter(
		(entry) => entry.date >= from && entry.date <= today && entry.servings > 0
	);
	const slot = (entry: FillHistoryEntry) => `${entry.date}|${entry.mealType}`;
	const mealCalories = new Map<string, number>();
	for (const entry of recent) {
		mealCalories.set(slot(entry), (mealCalories.get(slot(entry)) ?? 0) + entry.calories);
	}
	const logged = new Map<string, FillHistoryEntry[]>();
	for (const entry of recent) {
		if (entry.key !== null) logged.set(entry.key, [...(logged.get(entry.key) ?? []), entry]);
	}
	return items.flatMap((item) => {
		const entries = logged.get(item.key) ?? [];
		const dishes = entries.filter(
			(entry) => entry.calories > 0 && entry.calories >= mealCalories.get(slot(entry))! * DISH_SHARE
		);
		if (dishes.length === 0 && (entries.length > 0 || item.rating === null)) return [];
		const meals: Record<string, number> = {};
		const amounts = new Map<number, number>();
		for (const entry of dishes) {
			meals[entry.mealType] = (meals[entry.mealType] ?? 0) + 1;
			amounts.set(entry.servings, (amounts.get(entry.servings) ?? 0) + 1);
		}
		const [usual] = [...amounts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
		return [{ ...item, servings: usual?.[0] ?? 1, meals }];
	});
};
