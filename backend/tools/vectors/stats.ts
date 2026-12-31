// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/stats.ts
import { buildEatingPatterns, summarizeMealSlots } from '../../../src/lib/server/eating-patterns';
import { buildNutrientGapReport } from '../../../src/lib/server/nutrient-gaps';
import { scoreNutrientCandidates } from '../../../src/lib/server/nutrient-scoring';
import { RDA_VALUES } from '../../../src/lib/analytics/rda';
import { shiftDate } from '../../../src/lib/utils/dates';
import { randomizer, record, write } from './lib';

const r = randomizer(19);
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const some = <T>(min: number, max: number, make: (i: number) => T) =>
	times(min + r.int(max - min + 1), make);
const amount = (top: number) =>
	r.pick([0, 0.1, 0.7, 2, top, Math.round(r.next() * top * 100) / 100, r.next() * top]);
const day = (span: number) =>
	shiftDate(r.pick(['2026-03-01', '2026-10-01', '2025-12-15']), r.int(span));
const instant = (date: string) =>
	r.chance(0.9)
		? `${date}T${String(r.int(24)).padStart(2, '0')}:${String(r.int(60)).padStart(2, '0')}:00.000Z`
		: r.pick(['', 'gestern']);
const zones = ['UTC', 'Europe/Zurich', 'America/New_York', 'Asia/Kathmandu', 'Pacific/Chatham'];
const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Znüni', ''];
const names = ['Brot', 'Äpfel', 'apfel', 'Apfel', 'Ovo', 'Käse', 'kase', 'Reis', 'é', 'é'];
const id = () => r.pick(['a', 'b', 'c', 'd', 'e', null, null]);

const keys = RDA_VALUES.map((v) => v.nutrientKey);
const nutrientsOf = (some_: string[]) =>
	Object.fromEntries(
		keys.map((key) => [
			key,
			some_.includes(key) && r.chance(0.8)
				? amount(key === 'sodium' ? 3000 : key === 'vitaminB3' ? 20 : 60)
				: null
		])
	);

const report = () => {
	const used = times(r.int(12), () => r.pick([...keys, 'sodium', 'fiber', 'vitaminB3', 'iron']));
	const dates = some(1, 4, () => day(20)).sort();
	const entries = some(0, 14, () => ({
		date: r.pick(dates),
		mealType: r.pick(meals),
		eatenAt: '2026-03-01T12:00:00.000Z',
		foodId: id(),
		recipeId: id(),
		foodName: r.pick(names),
		calories: r.pick([0, 120, 800.5, r.next() * 900]),
		protein: amount(40),
		servings: r.pick([1, 0.5]),
		supplement: r.chance(0.2),
		nutrients: nutrientsOf(used)
	})).sort((a, b) => a.date.localeCompare(b.date));
	return {
		entries,
		sex: r.pick(['male', 'female', null] as const),
		referenceSet: r.pick(['us', 'ch', 'custom', 'x']),
		customReferences: r.pick([
			null,
			{ iron: 2, sodium: 900, vitaminB3: 30, fiber: 500000, zinc: -1, calcium: 1100.5 }
		]),
		goals: r.pick([
			null,
			{ fiberGoal: 30, sodiumGoal: 1500 },
			{ fiberGoal: 0, sodiumGoal: null },
			{ fiberGoal: null, sodiumGoal: 0.5 }
		]),
		minCoverage: r.pick([0, 0.7, 1]),
		topContributors: r.pick([0, 1, 3, 20]),
		window: { startDate: dates[0], endDate: dates[dates.length - 1] }
	};
};

const gapsFor = () =>
	some(0, 4, () => {
		const key = r.pick(['iron', 'calcium', 'vitaminC', 'sodium', 'omega3']);
		return {
			key,
			unit: 'mg',
			label: key,
			deficitPerDay: r.pick([0, -1, 2, 10, r.next() * 40]),
			target: r.pick([0, 10, 1000]),
			deficitFraction: r.pick([0, 0.5, 1, r.next()])
		};
	});

const candidate = () => ({
	kind: r.pick(['food', 'recipe', 'catalog'] as const),
	id: String(r.int(1000)),
	name: r.pick(names),
	brand: r.pick([null, 'Hof']),
	servingSize: r.pick([1, 100]),
	servingUnit: r.pick(['g', 'serving']),
	caloriesPerServing: r.pick([0, 4.9, 5, 120, 900, 5000]),
	amounts: {
		iron: r.pick([null, 0, 1, 10, r.next() * 20]),
		calcium: r.pick([null, 100, r.next() * 900]),
		vitaminC: r.pick([null, -1, 50]),
		sodium: r.pick([null, 400]),
		omega3: r.pick([null, r.next() * 3])
	},
	isFavorite: r.chance(0.3),
	timesLogged: r.pick([0, 1, 2, 7, 33, 98, 99, 100, 5000, r.int(99)]),
	lastLoggedDate: r.pick([null, '2026-03-31', '2026-03-01', '2026-02-28', '2025-01-01', 'x'])
});

const context = () => ({
	avgCalories: r.pick([0, 1800, 2400.5]),
	today: '2026-03-31',
	...r.pick([{}, { recentDays: 0 }, { recentDays: 400 }])
});

const entry = (dates: string[]) => {
	const date = r.pick(dates);
	return {
		date,
		mealType: r.pick(meals),
		eatenAt: instant(date),
		calories: r.pick([0, 250, r.next() * 900]),
		protein: amount(50),
		foodId: id(),
		recipeId: id(),
		foodName: r.pick(names),
		supplement: r.chance(0.15)
	};
};
const entries = () => {
	const dates = some(1, 30, () => day(120)).sort();
	return some(0, 40, () => entry(dates));
};

const patterns = () => ({
	entries: entries(),
	days: some(0, 20, () => ({
		date: day(60),
		calories: r.next() * 3000,
		protein: amount(150),
		carbs: amount(300),
		fat: amount(100),
		fiber: amount(40)
	})),
	timeZone: r.pick(zones),
	bodyWeightKg: r.pick([null, 0, 45, 82.4]),
	...r.pick([{}, { maxDiversityWeeks: 2 }, { maxDiversityWeeks: 0 }, { maxDiversityWeeks: -1 }])
});

write('stats', {
	gapReport: record(
		buildNutrientGapReport,
		times(90, () => [report()] as [ReturnType<typeof report>])
	),
	scoring: record(
		scoreNutrientCandidates,
		times(150, () => [some(0, 7, candidate), gapsFor(), context()] as const).map(
			(call) => [...call] as Parameters<typeof scoreNutrientCandidates>
		)
	),
	mealSlots: record(
		summarizeMealSlots,
		times(40, () => [entries(), r.pick(zones)] as [ReturnType<typeof entries>, string])
	),
	patterns: record(
		buildEatingPatterns,
		times(50, () => [patterns()] as [ReturnType<typeof patterns>])
	),
	log10: record(
		(n: number) => Math.log10(n),
		times(200, (i) => [i + 1] as [number])
	)
});
