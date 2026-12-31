// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/recap.ts
import dates from '../../../tests/fixtures/shared/recap-dates.json';
import inputFixture from '../../../tests/fixtures/shared/recap-input.json';
import * as availability from '../../../src/lib/recap/availability';
import { buildRecap } from '../../../src/lib/recap/build';
import type { RecapInput } from '../../../src/lib/recap/input';
import { activeWeeks, HABITS, isHabit, type Habit } from '../../../src/lib/recap/relevance';
import { randomizer, record, write } from './lib';

const r = randomizer(17);
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const some = <T>(min: number, max: number, make: (i: number) => T) =>
	times(min + r.int(max - min + 1), make);

// A year of a diary is too long to keep as it is: the vectors hold rows of
// numbers, and both sides spell them out the same way.
type Compact = {
	year: number;
	timeZone: string;
	waterGoalMl: number;
	earlier: { days: number; foods: string[] };
	meals: string[];
	foods: [string | null, string | null][];
	/** day, meal, food, calories, protein, carbs, fat, fiber, minute, supplement */
	entries: (number | null)[][];
	weights: [number, number][];
	/** day, minutes, minute of bedtime, minute of waking */
	sleep: (number | null)[][];
	supplements: [number, string][];
	water: [number, number][];
	/** minute of the year it starts, minutes it lasts */
	fasts: [number, number][];
};

function expand(c: Compact): RecapInput {
	const start = Date.UTC(c.year, 0, 1);
	const date = (day: number) => new Date(start + day * 86_400_000).toISOString().slice(0, 10);
	const at = (minute: number) => new Date(start + minute * 60_000).toISOString();
	const of = (day: number, minute: number | null) =>
		minute === null ? null : at(day * 1440 + minute);
	return {
		year: c.year,
		timeZone: c.timeZone,
		waterGoalMl: c.waterGoalMl,
		earlier: c.earlier,
		entries: c.entries.map(
			([day, meal, food, calories, protein, carbs, fat, fiber, minute, supplement]) => ({
				date: date(day!),
				meal: c.meals[meal!],
				food: c.foods[food!][0],
				name: c.foods[food!][1],
				calories: calories!,
				protein: protein!,
				carbs: carbs!,
				fat: fat!,
				fiber: fiber!,
				eatenAt: of(day!, minute),
				supplement: supplement === 1
			})
		),
		weights: c.weights.map(([day, kg]) => ({ date: date(day), kg })),
		sleep: c.sleep.map(([day, minutes, bed, wake]) => ({
			date: date(day!),
			minutes: minutes!,
			bedtime: of(day!, bed),
			wakeTime: of(day!, wake)
		})),
		supplements: c.supplements.map(([day, name]) => ({ date: date(day), name })),
		water: c.water.map(([day, ml]) => ({ date: date(day), ml })),
		fasts: c.fasts.map(([from, minutes]) => ({ startedAt: at(from), endedAt: at(from + minutes) }))
	};
}

const zones = [
	'UTC',
	'Europe/Zurich',
	'Europe/Zurich',
	'America/New_York',
	'Asia/Kathmandu',
	'Pacific/Auckland',
	'America/Santiago'
];
const names = [
	'Apfel',
	'apfel',
	'Äpfel',
	'Apfelmus',
	'Müesli',
	'Muesli',
	'Zopf',
	'Öl',
	'Oats',
	'Curry',
	'Rösti',
	'Znüni',
	'zmorge',
	'Snack',
	'Lunch',
	' Frühstück ',
	'Essen',
	'Pizza',
	'Éclair',
	'eclair',
	'Crème',
	'10 Eier',
	'2 Eier',
	'co-op',
	'Coop',
	'coop bread',
	'Ölsardinen'
];
const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Znüni'];
const amount = (top: number) =>
	r.pick([0, Math.round(r.next() * top), Math.round(r.next() * top * 10) / 10, r.next() * top]);

type Shape = { days: number; span: number; foods: number; perDay: number; habits: number };

function make(shape: Shape): Compact {
	const year = r.pick([2024, 2025, 2026, 2026]);
	const length = year % 4 === 0 ? 366 : 365;
	const offset = r.int(Math.max(1, length - shape.span));
	const chance = Math.min(1, shape.days / shape.span);
	const foods: Compact['foods'] = times(shape.foods, (i) => {
		const name = r.chance(0.6) ? `${r.pick(names)} ${r.int(30)}` : r.pick(names);
		const kind = r.pick(['food', 'food', 'food', 'recipe', 'quick']);
		return [kind === 'quick' ? `quick:${name.toLowerCase()}` : `${kind}:${i}`, name];
	});
	foods.push([null, null], ['food:noname', null], ['food:empty', '']);
	// Where the food comes from: a few are eaten far more often than the rest.
	const skew = r.pick([1, 2, 4]);
	const food = () => Math.floor(r.next() ** skew * foods.length);
	const usual = meals.map((_, i) => 360 + i * 180 + r.int(120));
	const spread = r.pick([5, 20, 60, 400]);
	const weekendFactor = r.pick([1, 1.05, 1.3, 0.8]);
	const c: Compact = {
		year,
		timeZone: r.pick(zones),
		waterGoalMl: r.pick([2000, 2500]),
		earlier: {
			days: r.pick([0, 29, 30, 400]),
			foods: foods.filter(() => r.chance(0.3)).flatMap(([key]) => (key ? [key] : []))
		},
		meals,
		foods,
		entries: [],
		weights: [],
		sleep: [],
		supplements: [],
		water: [],
		fasts: []
	};
	const habit = times(5, () =>
		r.chance(shape.habits) ? r.pick([0.15, 0.5, 0.95]) : r.pick([0, 0.03])
	);
	const trend = (r.next() - 0.5) / 30;
	const supplements = ['Vitamin D', 'Eisen', 'Magnesium', 'Ömega', 'omega', 'B12', 'Zink'];
	for (let i = -3; i < shape.span + 3; i++) {
		const day = offset + i;
		const weekend = [0, 6].includes(new Date(Date.UTC(year, 0, 1 + day)).getUTCDay());
		if (r.chance(chance)) {
			const bulk = r.chance(0.05) ? 600 + r.int(600) : null;
			for (let n = 1 + r.int(shape.perDay * 2 - 1); n > 0; n--) {
				const meal = r.int(r.chance(0.1) ? 5 : 4);
				const minute =
					bulk !== null ? bulk + r.int(12) : usual[meal] + r.int(spread) - (spread >> 1);
				const huge = r.chance(0.002) ? 13_000 : 0;
				c.entries.push([
					day,
					meal,
					food(),
					huge || Math.round(amount(900) * (weekend ? weekendFactor : 1) * 10) / 10,
					amount(60),
					amount(90),
					amount(40),
					amount(12),
					r.chance(0.8) ? minute : null,
					r.chance(0.03) ? 1 : 0
				]);
			}
		}
		if (r.chance(habit[0])) c.water.push([day, r.pick([0, 500, 2000, 2500, amount(4000)])]);
		if (r.chance(habit[1]))
			c.sleep.push([
				day,
				Math.round(amount(600) + (weekend ? 40 : 0)),
				r.chance(0.8) ? r.int(300) - 200 : null,
				r.chance(0.7) ? 300 + r.int(300) : null
			]);
		if (r.chance(habit[2]))
			for (let n = 1 + r.int(3); n > 0; n--) c.supplements.push([day, r.pick(supplements)]);
		if (r.chance(habit[3]))
			c.weights.push([day, Math.round((80 + trend * i + r.next() - 0.5) * 100) / 100]);
		if (r.chance(habit[4]))
			c.fasts.push([day * 1440 + 1100 + r.int(300), r.pick([30, 59, 60, 720, 960, 960.5, 2000])]);
	}
	if (r.chance(0.5)) c.entries.reverse();
	return c;
}

const recap = (c: Compact) => buildRecap(expand(c));

/** Sixty plain days, which the odd ones below change. */
const plain = (change: (input: RecapInput) => void): [RecapInput] => {
	const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
	const input: RecapInput = {
		year: 2026,
		timeZone: 'Europe/Zurich',
		waterGoalMl: 2000,
		earlier: { days: 0, foods: [] },
		entries: times(60, (i) => ({
			date: day(i),
			meal: 'Lunch',
			food: 'food:a',
			name: 'Brot',
			calories: 500,
			protein: 10,
			carbs: 20,
			fat: 5,
			fiber: 2,
			eatenAt: `${day(i)}T11:00:00Z`,
			supplement: false
		})),
		weights: [],
		sleep: [],
		supplements: [],
		water: [],
		fasts: []
	};
	change(input);
	return [input];
};

write('recap', {
	odd: record(buildRecap, [
		plain((input) => input.entries.forEach((e) => (e.calories = 0))),
		plain((input) => input.entries.forEach((e, i) => (e.eatenAt = i % 2 ? 'x' : ''))),
		plain((input) =>
			input.entries.push(
				{ ...input.entries[0], date: 'x' },
				{ ...input.entries[0], date: '2025-12-31' }
			)
		),
		plain(
			(input) =>
				(input.fasts = times(20, (i) => ({
					startedAt: '2026-01-01T00:00:00Z',
					endedAt: i ? 'x' : ''
				})))
		),
		plain((input) =>
			input.entries.forEach((e, i) => Object.assign(e, { food: `food:${i}`, name: `Food ${i}` }))
		)
	]),
	years: record(recap, [
		...times(
			14,
			() =>
				[
					make({
						days: 250 + r.int(100),
						span: 360,
						foods: r.pick([12, 40, 90]),
						perDay: 3,
						habits: 0.8
					})
				] as [Compact]
		),
		...times(60, () => {
			const days = r.pick([59, 60, 62, 70, 100]);
			return [
				make({
					days,
					span: r.pick([days, days + 20, 200]),
					foods: r.pick([1, 6, 30]),
					perDay: r.pick([1, 2]),
					habits: 0.5
				})
			] as [Compact];
		})
	]),
	input: record(buildRecap, [[inputFixture as RecapInput]]),
	habit: record(
		isHabit,
		times(400, () => {
			const habit = r.pick(Object.keys(HABITS) as Habit[]);
			const step = r.pick([1, 1, 3, 7]);
			const from = r.int(100);
			return [
				habit,
				times(HABITS[habit] + r.int(7) - 3, (i) => from + i * step),
				r.pick([1, 8, 20, 33, 52])
			] as [Habit, number[], number];
		})
	),
	activeWeeks: record(
		activeWeeks,
		times(40, () => [some(0, 40, () => r.int(370) - 3)] as [number[]])
	),
	dates: record(
		(year: number, today: string) => [
			availability.recapUnlocksOn(year),
			availability.recapSettlesOn(year),
			availability.isRecapUnlocked(year, today),
			availability.isRecapSettled(year, today),
			availability.announcedRecapYear(today)
		],
		[
			...dates.cases.map((c) => [c.input.year, c.input.today] as [number, string]),
			...times(
				100,
				() =>
					[
						r.pick([2025, 2026, 2027]),
						`${r.pick([2025, 2026, 2027])}-${r.pick(['01-01', '01-07', '01-08', '01-31', '02-01', '12-30', '12-31', '07-15'])}`
					] as [number, string]
			)
		]
	)
});
