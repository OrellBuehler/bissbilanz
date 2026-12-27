import { shiftDate } from '$lib/analytics/date-utils';
import type {
	Leftover,
	PlanDay,
	PlanNutrition,
	PlannedMeal,
	PlannedMealDraft,
	PlanWeek
} from './types';

/** How many days after cooking the rest of a dish is offered again. */
export const LEFTOVER_DAYS = 3;

const DAY_MS = 86_400_000;
const NUTRIENTS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const;

const round = (value: number, decimals: number) =>
	Math.round(value * 10 ** decimals) / 10 ** decimals;

const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The Monday of the week a day is in. */
export const weekStart = (date: string): string => shiftDate(date, -weekday(date));

/** The ISO 8601 week number: week 1 is the one with the year's first Thursday. */
export const isoWeek = (date: string): number => {
	const thursday = shiftDate(weekStart(date), 3);
	const yearStart = Date.parse(`${thursday.slice(0, 4)}-01-01T00:00:00Z`);
	return Math.floor((Date.parse(`${thursday}T00:00:00Z`) - yearStart) / DAY_MS / 7) + 1;
};

const nutritionOf = (meals: PlannedMeal[]): PlanNutrition => {
	const total = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
	for (const meal of meals) {
		for (const key of NUTRIENTS) total[key] += (meal[key] ?? 0) * meal.servings;
	}
	return total;
};

const rounded = (value: PlanNutrition): PlanNutrition => ({
	calories: round(value.calories, 0),
	protein: round(value.protein, 1),
	carbs: round(value.carbs, 1),
	fat: round(value.fat, 1),
	fiber: round(value.fiber, 1)
});

export const planWeek = (meals: PlannedMeal[], date: string): PlanWeek => {
	const start = weekStart(date);
	const sum = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
	let plannedDays = 0;
	const days: PlanDay[] = Array.from({ length: 7 }, (_, offset) => {
		const day = shiftDate(start, offset);
		const ofDay = meals.filter((meal) => meal.date === day);
		const nutrition = nutritionOf(ofDay);
		if (ofDay.some((meal) => meal.calories !== null)) {
			plannedDays += 1;
			for (const key of NUTRIENTS) sum[key] += nutrition[key];
		}
		return { date: day, meals: ofDay.length, ...rounded(nutrition) };
	});
	return {
		start,
		end: shiftDate(start, 6),
		isoWeek: isoWeek(start),
		days,
		plannedDays,
		average:
			plannedDays === 0
				? null
				: rounded({
						calories: sum.calories / plannedDays,
						protein: sum.protein / plannedDays,
						carbs: sum.carbs / plannedDays,
						fat: sum.fat / plannedDays,
						fiber: sum.fiber / plannedDays
					})
	};
};

/** The planned meals of a day that are not in the diary yet. */
export const openPlannedMeals = (
	meals: PlannedMeal[],
	date: string,
	loggedMealIds: string[]
): PlannedMeal[] =>
	meals.filter((meal) => meal.date === date && !meal.logged && !loggedMealIds.includes(meal.id));

export const plannedCalories = (meals: PlannedMeal[]): number =>
	round(nutritionOf(meals).calories, 0);

/** Servings eaten of what a meal cooks: its own and the leftovers of it. */
export const eatenServings = (meals: PlannedMeal[], cook: PlannedMeal): number =>
	meals
		.filter((meal) => meal.id === cook.id || meal.leftoverOfId === cook.id)
		.reduce((total, meal) => total + meal.servings * meal.people, 0);

/** Servings of a cooked dish nobody eats yet. */
export const leftoverRest = (meals: PlannedMeal[], cook: PlannedMeal): number =>
	cook.leftoverOfId !== null || cook.cookedServings === null
		? 0
		: Math.max(0, round(cook.cookedServings - eatenServings(meals, cook), 2));

/** Dishes cooked in the days up to `date` that still have something left, the latest first. */
export const openLeftovers = (meals: PlannedMeal[], date: string): Leftover[] =>
	meals
		.filter((meal) => meal.date <= date && meal.date >= shiftDate(date, -LEFTOVER_DAYS))
		.map((meal) => ({ mealId: meal.id, date: meal.date, servings: leftoverRest(meals, meal) }))
		.filter((leftover) => leftover.servings > 0)
		.sort((a, b) => (a.date === b.date ? (a.mealId < b.mealId ? -1 : 1) : a.date < b.date ? 1 : -1))
		.map(({ mealId, servings }) => ({ mealId, servings }));

/**
 * The meals of one week for another, filling only the slots (day and meal type)
 * that are still empty there. `ids` are the new meals' ids, one per meal of the
 * source week at most.
 */
export const copyWeek = (
	meals: PlannedMeal[],
	from: string,
	to: string,
	ids: string[]
): PlannedMealDraft[] => {
	const source = weekStart(from);
	const target = weekStart(to);
	const days = Math.round((Date.parse(target) - Date.parse(source)) / DAY_MS);
	const taken = new Set(
		meals
			.filter((meal) => weekStart(meal.date) === target)
			.map((meal) => `${meal.date}|${meal.mealType}`)
	);
	const copied = meals
		.filter((meal) => weekStart(meal.date) === source)
		.map((meal) => ({ meal, date: shiftDate(meal.date, days) }))
		.filter(({ meal, date }) => !taken.has(`${date}|${meal.mealType}`));
	const newId = new Map(copied.map(({ meal }, index) => [meal.id, ids[index]]));
	return copied.map(({ meal, date }) => ({
		id: newId.get(meal.id) as string,
		date,
		mealType: meal.mealType,
		foodId: meal.foodId,
		recipeId: meal.recipeId,
		servings: meal.servings,
		people: meal.people,
		cookedServings: meal.cookedServings,
		leftoverOfId: (meal.leftoverOfId && newId.get(meal.leftoverOfId)) || null,
		quickName: meal.quickName,
		quickCalories: meal.quickCalories,
		quickProtein: meal.quickProtein,
		quickCarbs: meal.quickCarbs,
		quickFat: meal.quickFat,
		quickFiber: meal.quickFiber
	}));
};

export type PlannedEntry = {
	plannedMealId: string;
	date: string;
	mealType: string;
	servings: number;
	foodId?: string;
	recipeId?: string;
	quickName?: string;
	quickCalories?: number;
	quickProtein?: number | null;
	quickCarbs?: number | null;
	quickFat?: number | null;
	quickFiber?: number | null;
};

/** The diary entry a planned meal becomes; null for a keyword, whose calories the user has to give. */
export const plannedEntry = (meal: PlannedMeal): PlannedEntry | null => {
	const entry = {
		plannedMealId: meal.id,
		date: meal.date,
		mealType: meal.mealType,
		servings: meal.servings
	};
	if (meal.foodId !== null) return { ...entry, foodId: meal.foodId };
	if (meal.recipeId !== null) return { ...entry, recipeId: meal.recipeId };
	if (meal.quickName === null || !meal.quickCalories) return null;
	return {
		...entry,
		quickName: meal.quickName,
		quickCalories: meal.quickCalories,
		quickProtein: meal.quickProtein,
		quickCarbs: meal.quickCarbs,
		quickFat: meal.quickFat,
		quickFiber: meal.quickFiber
	};
};
