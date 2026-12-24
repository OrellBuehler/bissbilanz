import { describe, expect, test } from 'vitest';
import { buildRecap } from '$lib/recap/build';
import { recapInputSchema } from '$lib/recap/input';
import { at, emptyInput, entry, fullDiary, isoDay } from '../helpers/recap-diary';

const days = (count: number, from = 0) =>
	Array.from({ length: count }, (_, i) => isoDay(2026, from + i));

const build = (input: Parameters<typeof buildRecap>[0]) => {
	const recap = buildRecap(input);
	if (!recap) throw new Error('no recap');
	return recap;
};

describe('buildRecap', () => {
	const input = fullDiary();
	const recap = build(input);

	test('the sample diary passes the input schema', () => {
		expect(recapInputSchema.safeParse(input).success).toBe(true);
	});

	test('is deterministic', () => {
		expect(buildRecap(fullDiary())).toEqual(recap);
	});

	test('a full year fills every section', () => {
		for (const key of [
			'foods',
			'clock',
			'newFoods',
			'feast',
			'water',
			'fasting',
			'supplements',
			'sleep',
			'weight'
		] as const) {
			expect(recap[key], key).not.toBeNull();
		}
	});

	test('counts days and the longest streak', () => {
		expect(recap.days.total).toBe(365);
		expect(recap.days.map).toHaveLength(365);
		expect(recap.days.map.split('1')).toHaveLength(recap.days.logged + 1);
		expect(recap.days.streak).toEqual({ days: 64, from: 103, to: 166 });
	});

	test('sums energy and macros over every entry, supplements included', () => {
		const kcal = input.entries.reduce((s, e) => s + e.calories, 0);
		expect(recap.energy.calories).toBe(Math.round(kcal));
		expect(recap.energy.average).toBe(Math.round(kcal / recap.days.logged));
		expect(recap.feast!.daily.reduce((a, b) => a + b, 0)).toBeCloseTo(kcal, -2);
	});

	test('ranks foods, keeps supplements out and names the food that was overtaken', () => {
		const { items, overtook } = recap.foods!;
		const names = items.map((i) => i.name);
		expect(names).toContain('Strawberries');
		expect(names).not.toContain('Vitamin D3');
		expect(names).not.toContain('Lunch');
		for (const item of items) expect(item.weeks.at(-1)).toBe(item.count);
		expect([...items].sort((a, b) => b.count - a.count)).toEqual(items);
		if (overtook) expect(overtook.name).not.toBe(items[0].name);
	});

	test('finds lunch as the most punctual meal', () => {
		const { clock } = recap;
		const punctual = clock!.meals[clock!.punctual!];
		expect(punctual.meal).toBe('Lunch');
		expect(Math.abs(punctual.minute - 738)).toBeLessThanOrEqual(2);
		expect(recap.type.key).toBe('clockwork');
	});

	test('picks the feast and what was on it', () => {
		expect(recap.feast!.day).toBe(212);
		expect(recap.feast!.items[0]).toEqual({ name: 'Cervelat', calories: 2400 });
	});

	test('counts only foods from before the year as known', () => {
		expect(recap.newFoods!.kind).toBe('new');
		expect(recap.newFoods!.months.reduce((a, b) => a + b, 0)).toBe(recap.newFoods!.total);
		expect(recap.newFoods!.peakMonth).toBe(7);
		const first = build({ ...input, earlier: { ...input.earlier, days: 5 } }).newFoods!;
		expect(first.kind).toBe('different');
		expect(first.total).toBeGreaterThan(recap.newFoods!.total);
		expect(first.peakMonth).not.toBe(0);
	});

	test('reads the weight change and the energy behind it', () => {
		const weight = recap.weight!;
		expect(weight.changeKg).toBeLessThan(-2);
		expect(weight.burned!).toBeGreaterThan(weight.eaten!);
		expect(weight.burned! - weight.eaten!).toBeLessThan(90);
	});

	test('averages bedtimes across midnight', () => {
		expect(recap.sleep!.bedtime!).toBeGreaterThan(1380);
		expect(recap.sleep!.weekendExtraMinutes!).toBeGreaterThan(30);
	});

	test('reports fasts by the day they ended', () => {
		expect(recap.fasting!.longest).toEqual({ day: 200, hours: 24 });
		expect(recap.fasting!.fasts).toHaveLength(recap.fasting!.count);
	});

	test('survives a round trip through JSON', () => {
		expect(JSON.parse(JSON.stringify(recap))).toEqual(recap);
		expect(JSON.stringify(recap).length).toBeLessThan(60_000);
	});
});

describe('too little data', () => {
	const diary = (count: number) =>
		emptyInput({ entries: days(count).map((date) => entry({ date })) });

	test('no review below 60 logged days', () => {
		expect(buildRecap(diary(59))).toBeNull();
		expect(buildRecap(diary(60))).not.toBeNull();
	});

	test('days with nothing but supplements are not logged days', () => {
		const input = diary(60);
		input.entries[0].supplement = true;
		expect(buildRecap(input)).toBeNull();
	});

	test('a plain diary has none of the optional sections', () => {
		const recap = build(diary(90));
		expect(recap).toMatchObject({
			foods: null,
			clock: null,
			newFoods: null,
			water: null,
			fasting: null,
			supplements: null,
			sleep: null,
			weight: null
		});
	});

	test('a feature tried for a week stays out', () => {
		const input = fullDiary();
		for (const key of ['water', 'sleep', 'supplements', 'weights'] as const)
			(input[key] as unknown[]).splice(7);
		input.fasts.splice(3);
		expect(build(input)).toMatchObject({
			water: null,
			sleep: null,
			supplements: null,
			weight: null,
			fasting: null
		});
	});

	test('a feature used hard for two months of a full year and then dropped stays out', () => {
		const input = fullDiary();
		input.water = input.water.filter((row) => row.date < '2026-03-01');
		expect(input.water.length).toBeGreaterThan(40);
		expect(build(input).water).toBeNull();
	});

	test('the same two months count when the diary itself is that young', () => {
		const input = fullDiary();
		input.entries = input.entries.filter((row) => row.date < '2026-03-20');
		input.water = input.water.filter((row) => row.date < '2026-03-20');
		expect(build(input).water).not.toBeNull();
	});
});

describe('meal times', () => {
	const threeMeals = (minutes: [number, number, number]) =>
		emptyInput({
			entries: days(80).flatMap((date, day) =>
				(['Breakfast', 'Lunch', 'Dinner'] as const).map((meal, i) =>
					entry({ date, meal, eatenAt: at(2026, day, minutes[i]) })
				)
			)
		});

	test('are read in the time zone of the user', () => {
		const input = { ...threeMeals([420, 720, 1080]), timeZone: 'Asia/Kolkata' };
		const minutes = build(input).clock!.meals.map((m) => m.minute);
		expect(minutes.sort((a, b) => a - b)).toEqual([750, 1050, 1410]);
	});

	test('a day typed in afterwards has no usable times', () => {
		expect(build(threeMeals([1290, 1292, 1295])).clock).toBeNull();
	});

	test('an entry logged on another day has no usable time', () => {
		const input = threeMeals([420, 720, 1080]);
		for (const row of input.entries) row.eatenAt = at(2026, 200, 600);
		expect(build(input).clock).toBeNull();
	});
});

test('a leap year has 366 days', () => {
	const entries = Array.from({ length: 366 }, (_, i) => entry({ date: isoDay(2028, i) }));
	expect(build(emptyInput({ year: 2028, entries })).days).toMatchObject({
		logged: 366,
		total: 366
	});
});

test('a mistyped day is not the feast', () => {
	const entries = days(80).map((date) => entry({ date }));
	entries[10].calories = 60_000;
	entries[20].calories = 3000;
	expect(build(emptyInput({ entries })).feast!.day).toBe(20);
});
