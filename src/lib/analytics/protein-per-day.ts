import { type ConfidenceLevel, getConfidenceLevel } from './correlation';

export type LowestProteinMeal = {
	mealType: string;
	/** Grams on an average day with this meal. */
	avgProtein: number;
};

export type ProteinPerDayResult = {
	/** Grams, averaged over the days with entries. */
	avgPerDay: number;
	/** `avgPerDay` per kg of body weight; null without a weight. */
	perKg: number | null;
	lowestMeal: LowestProteinMeal | null;
	confidence: ConfidenceLevel;
	/** Days with entries. */
	sampleSize: number;
};

const SNACKS = 'Snacks';

/**
 * Daily protein, which matters more than how it is split across meals. The lowest
 * meal is a hint where there is room: among the meal types logged on at least half
 * of the days (two or more, "Snacks" never counts), the one with the least protein
 * on the days it was logged. A tie goes to the earlier one in `mealOrder`, meals it
 * does not name last and alphabetically.
 */
export function computeProteinPerDay(
	entries: { date: string; mealType: string; protein: number }[],
	bodyWeightKg: number | null | undefined,
	mealOrder: readonly string[] = []
): ProteinPerDayResult {
	const dates = new Set<string>();
	const meals = new Map<string, { protein: number; dates: Set<string> }>();
	let total = 0;
	for (const entry of entries) {
		dates.add(entry.date);
		total += entry.protein;
		let meal = meals.get(entry.mealType);
		if (!meal) {
			meal = { protein: 0, dates: new Set() };
			meals.set(entry.mealType, meal);
		}
		meal.protein += entry.protein;
		meal.dates.add(entry.date);
	}

	const sampleSize = dates.size;
	const avgPerDay = sampleSize > 0 ? total / sampleSize : 0;

	const position = (mealType: string) => {
		const index = mealOrder.indexOf(mealType);
		return index === -1 ? mealOrder.length : index;
	};
	const usual = [...meals]
		.filter(([mealType, meal]) => mealType !== SNACKS && meal.dates.size * 2 >= sampleSize)
		.map(([mealType, meal]) => ({ mealType, avgProtein: meal.protein / meal.dates.size }))
		.sort(
			(a, b) =>
				a.avgProtein - b.avgProtein ||
				position(a.mealType) - position(b.mealType) ||
				(a.mealType < b.mealType ? -1 : 1)
		);

	return {
		avgPerDay,
		perKg:
			sampleSize > 0 && bodyWeightKg !== null && bodyWeightKg !== undefined && bodyWeightKg > 0
				? avgPerDay / bodyWeightKg
				: null,
		lowestMeal: usual.length >= 2 ? usual[0] : null,
		confidence: getConfidenceLevel(sampleSize),
		sampleSize
	};
}
