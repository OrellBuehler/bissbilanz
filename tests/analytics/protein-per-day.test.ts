import { describe, expect, test } from 'vitest';
import { computeProteinPerDay } from '../../src/lib/analytics/protein-per-day';

const day = (i: number) => `2026-03-${String(i + 1).padStart(2, '0')}`;
const days = (count: number, meals: (i: number) => [string, number][]) =>
	Array.from({ length: count }, (_, i) =>
		meals(i).map(([mealType, protein]) => ({ date: day(i), mealType, protein }))
	).flat();

describe('computeProteinPerDay', () => {
	test('averages the days with entries and divides by the body weight', () => {
		const result = computeProteinPerDay(
			days(14, () => [
				['Breakfast', 9],
				['Lunch', 45],
				['Dinner', 54]
			]),
			80
		);

		expect(result).toEqual({
			avgPerDay: 108,
			perKg: 1.35,
			lowestMeal: { mealType: 'Breakfast', avgProtein: 9 },
			confidence: 'medium',
			sampleSize: 14
		});
	});

	test('has no value per kg without a usable weight', () => {
		const entries = days(7, () => [['Lunch', 100]]);
		expect(computeProteinPerDay(entries, null).perKg).toBeNull();
		expect(computeProteinPerDay(entries, 0).perKg).toBeNull();
		expect(computeProteinPerDay([], 80)).toEqual({
			avgPerDay: 0,
			perKg: null,
			lowestMeal: null,
			confidence: 'insufficient',
			sampleSize: 0
		});
	});

	test('counts several entries of a meal as one meal, on the days it was logged', () => {
		const result = computeProteinPerDay(
			days(8, (i) => [
				...(i % 2 === 0
					? ([
							['Breakfast', 6],
							['Breakfast', 8]
						] as [string, number][])
					: []),
				['Dinner', 60]
			]),
			null
		);
		expect(result.lowestMeal).toEqual({ mealType: 'Breakfast', avgProtein: 14 });
		expect(result.avgPerDay).toBe(67);
	});

	test('skips snacks and meals logged on fewer than half of the days', () => {
		const result = computeProteinPerDay(
			days(8, (i) => [
				['Snacks', 1],
				...(i < 3 ? ([['Shake', 2]] as [string, number][]) : []),
				['Lunch', 30],
				['Dinner', 50]
			]),
			70
		);
		expect(result.lowestMeal?.mealType).toBe('Lunch');
	});

	test('needs two usual meals besides snacks', () => {
		const result = computeProteinPerDay(
			days(8, () => [
				['Snacks', 1],
				['Dinner', 50]
			]),
			70
		);
		expect(result.lowestMeal).toBeNull();
	});

	test('breaks a tie by the order of the meals, else alphabetically', () => {
		const entries = days(8, () => [
			['Lunch', 25],
			['Brunch', 25],
			['Dinner', 50]
		]);
		expect(computeProteinPerDay(entries, 70).lowestMeal?.mealType).toBe('Brunch');
		expect(
			computeProteinPerDay(entries, 70, ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Brunch'])
				.lowestMeal?.mealType
		).toBe('Lunch');
		expect(computeProteinPerDay(entries, 70, ['Dinner', 'Brunch']).lowestMeal?.mealType).toBe(
			'Brunch'
		);
	});
});
