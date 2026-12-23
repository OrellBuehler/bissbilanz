import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FoodSleepCard from '$lib/components/analytics/FoodSleepCard.svelte';
import NutrientSleepCard from '$lib/components/analytics/NutrientSleepCard.svelte';
import { shiftDate } from '$lib/utils/dates';

const START = '2026-03-01';
// No day predicts the next one, so the night before cannot stand in for the night after.
const ATE_PIZZA = [...'1001011001111100011011101010000'].map((c) => c === '1');

const evenings = ATE_PIZZA.map((ate, i) => ({ date: shiftDate(START, i), ate }));

/** A night is dated by the morning it ends, so the night after day D is D + 1. */
const nightsAfter = evenings.map(({ date, ate }, i) => ({
	date: shiftDate(date, 1),
	eveningCalories: null,
	sleepDurationMinutes: 420,
	sleepQuality: (ate ? 3 : 8) + (i % 2)
}));
/** The same ratings for the night that ended on the morning of day D, before the meal. */
const nightsBefore = nightsAfter.map((n) => ({ ...n, date: shiftDate(n.date, -1) }));

const text = (html: string) =>
	html
		.split('<')
		.map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1)))
		.join(' ')
		.split(/\s+/)
		.join(' ');

const mealEntries = evenings.map(({ date, ate }) => ({
	date,
	mealType: 'Dinner',
	eatenAt: new Date(`${date}T20:00:00`).toISOString(),
	foodId: ate ? 'pizza' : 'salad',
	recipeId: null,
	calories: 700,
	foodName: ate ? 'Pizza' : 'Salad'
}));

const nutrientSeries = evenings.map(({ date, ate }, i) => ({
	date,
	calories: (ate ? 2600 : 1900) + (i % 3) * 10,
	protein: 100,
	carbs: 200,
	fat: 70,
	fiber: 25
}));

describe('sleep insights compare a day with the night after it', () => {
	const foodCard = (sleepFoodData: typeof nightsAfter) =>
		text(render(FoodSleepCard, { props: { sleepFoodData, mealEntries } }).body);
	const nutrientCard = (sleepFoodData: typeof nightsAfter) =>
		text(
			render(NutrientSleepCard, {
				props: { sleepFoodData, nutrientSeries: nutrientSeries as never }
			}).body
		);

	it('Food & Sleep names the food eaten before the poor nights', () => {
		const card = foodCard(nightsAfter);
		expect(card).toContain('Worse sleep Pizza −5.1');
	});

	it('Food & Sleep ignores the night that ended before the meal', () => {
		expect(foodCard(nightsBefore)).not.toContain('Pizza');
	});

	it('Nutrients & Sleep correlates a day with the night after it', () => {
		expect(nutrientCard(nightsAfter)).toMatch(/Calories −0\.9/);
	});

	it('Nutrients & Sleep ignores the night that ended before the day', () => {
		expect(nutrientCard(nightsBefore)).not.toMatch(/Calories −/);
	});
});
