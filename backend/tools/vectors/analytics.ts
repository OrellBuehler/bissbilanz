// Run from the repository root:
//   bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/analytics.ts
import golden from '../../../analytics-parity/fixtures/golden-vectors.json';
import referenceFixture from '../../../tests/fixtures/shared/nutrient-references.json';
import intakeFixture from '../../../tests/fixtures/shared/supplement-intake.json';
import { coverageShare } from '../../../src/lib/analytics/aggregation';
import {
	computeCalorieCycling,
	computeCalorieFrontLoading
} from '../../../src/lib/analytics/calorie-patterns';
import { getConfidenceLevel } from '../../../src/lib/analytics/correlation';
import { aggregateEntriesByDay } from '../../../src/lib/analytics/daily-coverage';
import { computeFoodDiversity } from '../../../src/lib/analytics/food-diversity';
import * as localTime from '../../../src/lib/analytics/local-time';
import { computeMealRegularity } from '../../../src/lib/analytics/meal-regularity';
import { extractMealTimingPatterns } from '../../../src/lib/analytics/meal-timing';
import { weightMovingAverage } from '../../../src/lib/analytics/moving-average';
import { referenceIntake } from '../../../src/lib/analytics/niacin-equivalents';
import * as sets from '../../../src/lib/analytics/nutrient-reference-sets';
import * as reference from '../../../src/lib/analytics/nutrient-reference';
import * as distribution from '../../../src/lib/analytics/protein-distribution';
import { computeProteinPerDay } from '../../../src/lib/analytics/protein-per-day';
import { RDA_VALUES } from '../../../src/lib/analytics/rda';
import * as stats from '../../../src/lib/analytics/stats';
import { intakeEstimate, lowerBoundVerdict } from '../../../src/lib/analytics/supplement-intake';
import { calorieRange, measuredWeights } from '../../../src/lib/analytics/tdee';
import { computeWeekdayWeekendSplit } from '../../../src/lib/analytics/weekday-weekend';
import * as maintenance from '../../../src/lib/utils/maintenance';
import { averageTotals } from '../../../src/lib/utils/stats';
import { shiftDate } from '../../../src/lib/utils/dates';
import { randomizer, record, write } from './lib';

const r = randomizer(7);
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const some = <T>(min: number, max: number, make: (i: number) => T) =>
	times(min + r.int(max - min + 1), make);
const fixed = (value: number, digits: number) => Number(value.toFixed(digits));
const amount = (top: number) =>
	r.pick([
		0,
		0.1,
		0.2,
		0.7,
		top,
		fixed(r.next() * top, 1),
		fixed(r.next() * top, 2),
		r.next() * top
	]);
const day = (span = 60) =>
	shiftDate(r.pick(['2026-03-01', '2026-10-01', '2025-12-15']), r.int(span));
const zones = [
	'UTC',
	'Europe/Zurich',
	'America/New_York',
	'Asia/Kathmandu',
	'Pacific/Chatham',
	'Australia/Lord_Howe'
];
const instant = (date: string) => {
	const at = new Date(Date.parse(`${date}T00:00:00Z`) + r.int(30 * 60) * 60_000 - 3 * 3_600_000);
	const iso = at.toISOString();
	return r.pick([iso, iso, iso, iso.replace('.000Z', '+00:00'), iso.replace('.000Z', '+02:00')]);
};
const eatenAt = (date: string) =>
	r.pick([instant(date), instant(date), instant(date), null, 'soon']);
const mealTypes = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Znüni', 'brunch', ''];
const cases = <T = any>(fn: string): T[] =>
	(golden.cases as any[]).filter((c) => c.fn === fn).map((c) => c.input as T);
const fixtures = (file: { cases: any[] }, fn: string) =>
	file.cases.filter((c) => c.fn === fn).map((c) => c.input);

const timed = () => {
	const days = some(1, 12, () => day(20));
	return some(0, 30, () => {
		const date = r.pick(days);
		return { date, mealType: r.pick(mealTypes), eatenAt: eatenAt(date), calories: amount(900) };
	});
};
const minutes = () => {
	const centre = r.int(1440);
	const spread = r.pick([1, 20, 200, 720, 1440]);
	return some(0, 30, () => (centre + r.int(spread)) % 1440);
};
const opposite = [[0, 720], [360, 1080], [0, 480, 960], [100, 820], [5], [1439, 1], []];
const proteins = () => {
	const days = some(1, 30, () => day(40));
	return some(0, 60, () => ({
		date: r.pick(days),
		mealType: r.pick(mealTypes),
		protein: r.pick([0, 20, amount(60), amount(60)])
	}));
};
const dayTotals = () =>
	some(0, 40, () => ({
		date: day(),
		calories: r.pick([0, 2000, amount(3500), amount(3500)]),
		protein: amount(180),
		carbs: amount(400),
		fat: amount(130),
		fiber: amount(50)
	}));
const weightSeries = (span: number, max: number) => {
	const base = 60 + r.next() * 40;
	const slope = (r.next() - 0.5) / 5;
	const noise = r.pick([0, 0.05, 0.6, 3]);
	return some(0, max, () => {
		const offset = r.int(span);
		return {
			date: shiftDate('2026-02-01', offset),
			weightKg: r.chance(0.05)
				? null
				: fixed(base + slope * offset + (r.next() - 0.5) * noise, r.pick([1, 2]))
		};
	});
};
const report = () => {
	const span = r.pick([0, 3, 6, 7, 10, 28, 90]);
	const startDate = day(10);
	const endDate = shiftDate(startDate, r.chance(0.05) ? -2 : span);
	const trend = (r.next() - 0.5) / 8;
	const weighed = times(span + 1, (i) => i).filter(() => r.chance(r.pick([0.1, 0.5, 1])));
	const dated = r.chance(0.9);
	const weights = weighed.map((i) => ({
		weightKg: fixed(80 + trend * i + r.next() - 0.5, 1),
		...(dated && r.chance(0.98) ? { entryDate: shiftDate(startDate, i) } : {})
	}));
	const macro = () => r.pick([null, amount(800), amount(800)]);
	const entries = r.chance(0.08)
		? []
		: some(1, 40, () => ({
				date: shiftDate(startDate, r.int(span + 1)),
				calories: macro(),
				protein: null,
				carbs: null,
				fat: null,
				fiber: null,
				servings: r.pick([1, 0.5, 2, 1.3, amount(3)])
			}));
	const input = {
		entries,
		weights,
		fastingDays: some(0, 3, () => shiftDate(startDate, r.int(span + 1))),
		startDate,
		endDate
	} as maintenance.MaintenanceReportInput;
	if (r.chance(0.5)) input.muscleRatio = r.pick([0, 0.3, 1, r.next()]);
	return input;
};
const custom = () =>
	r.pick([
		null,
		Object.fromEntries(
			some(0, 8, () => [
				r.pick([...sets.REFERENCE_KEYS, 'nonsense', 'constructor']),
				r.pick([0, -3, 1, 80, 2.45, 229.99999999999997, 230, 230.01, 100000, 1e9, '5', null, true])
			])
		)
	]);
const set = () => r.pick(['us', 'ch', 'custom', 'custom', '', 'CH']);
const sex = () => r.pick(['male', 'female', null] as const);
const assess = () => {
	const entry = r.pick(
		r.pick([sets.nutrientReferenceTable('us'), sets.nutrientReferenceTable('ch')])
	);
	const top = Math.max(entry.rdaMale, entry.rdaFemale) * 1.5;
	const intake = r.pick([
		0,
		entry.rdaMale,
		entry.rdaFemale,
		entry.earMale ?? 1,
		entry.earFemale ?? 2,
		amount(top),
		amount(top)
	]);
	const zero = r.chance(0.1) ? { ...entry, rdaMale: 0, rdaFemale: 0 } : entry;
	return [zero, intake, sex(), r.pick([null, 0, 1500, amount(3000)])] as const;
};
const intakeDays = () =>
	some(0, 12, () => ({
		value: r.pick([null, 0, amount(100), amount(100)]),
		measured: r.chance(0.6)
	}));
const nutrientEntries = () => {
	const days = some(1, 6, () => day(10));
	return some(0, 20, () => ({
		date: r.pick(days),
		calories: r.pick([0, 0, amount(700), amount(700)]),
		...(r.chance(0.7) ? { iron: r.pick([null, 0, amount(9)]) } : {}),
		...(r.chance(0.7) ? { sodium: amount(2000) } : {})
	}));
};
const points = () => {
	const base = 50 + r.next() * 60;
	const noise = r.pick([0, 0.1, 1, 8]);
	const offsets = [...new Set(some(0, 40, () => r.int(60)))].sort((a, b) => a - b);
	return offsets.map((o) => ({ day: 20000 + o, value: fixed(base + (r.next() - 0.5) * noise, 2) }));
};

write('analytics', {
	minuteAngles: record(
		(m: number) => [Math.sin((2 * Math.PI * m) / 1440), Math.cos((2 * Math.PI * m) / 1440)],
		times(1440, (m) => [m] as [number])
	),
	exp: record(Math.exp, [
		[800],
		[-800],
		[1e300],
		[-1e300],
		...times(
			600,
			() =>
				[
					r.pick([
						0,
						1,
						-1,
						1e-20,
						-600,
						600,
						-720,
						-745,
						-746,
						710,
						r.next() * 40 - 30,
						r.next() * 1400 - 700
					])
				] as [number]
		)
	]),
	log: record(Math.log, [
		[0],
		[-1],
		...times(
			600,
			() =>
				[
					r.pick([1, 2, 1e-310, r.next(), 1 - r.next() / 20, 1 + r.next() / 20, r.next() * 1e6])
				] as [number]
		)
	]),
	coverage: record(
		coverageShare,
		times(150, () => [
			some(0, 6, () => ({ calories: r.pick([0, amount(500)]), present: r.chance(0.6) }))
		])
	),
	confidence: record(getConfidenceLevel, [
		...cases<any>('getConfidenceLevel').map((c) => [c.sampleSize] as [number]),
		[13],
		[29]
	]),
	days: record(
		aggregateEntriesByDay,
		times(80, () => [nutrientEntries(), ['iron', 'sodium', 'zinc']] as never)
	),
	minutes: record(localTime.localMinutesOfDay, [
		...cases<any>('localMinutesOfDay').map((c) => [c.isoString, c.timeZone] as [string, string]),
		...times(200, () => [r.pick([instant(day()), 'x', '']), r.pick(zones)] as [string, string])
	]),
	eatingDay: record(localTime.eatingDayOf, [
		...cases<any>('eatingDayOf').map((c) => [c.isoString, c.timeZone] as [string, string]),
		...times(
			300,
			() =>
				[
					r.pick([
						instant(day()),
						instant('2026-03-29'),
						instant('2026-10-25'),
						'x',
						'0999-01-01T00:00:00Z',
						'0000-01-01T00:00:00Z'
					]),
					r.pick(zones)
				] as [string, string]
		)
	]),
	// Math.atan2 has no port that agrees to the last bit, so this one is cut to nine
	// decimals on both sides.
	circularMean: record(
		(v: number[]) => localTime.circularMeanMinutes(v)?.toFixed(9) ?? null,
		[
			...cases<any>('circularMeanMinutes').map((c) => [c.values] as [number[]]),
			...opposite.map((v) => [v] as [number[]]),
			...times(400, () => [minutes()] as [number[]])
		]
	),
	circularStd: record(localTime.circularStdMinutes, [
		...cases<any>('circularStdMinutes').map((c) => [c.values] as [number[]]),
		...opposite.map((v) => [v] as [number[]]),
		...times(400, () => [minutes()] as [number[]])
	]),
	regularity: record(computeMealRegularity, [
		...cases<any>('computeMealRegularity').map(
			(c) => [c.entries, c.timeZone ?? 'UTC'] as [any, string]
		),
		[[], 'UTC'],
		...times(36, () => [timed(), r.pick(zones)] as [any, string])
	]),
	timing: record(extractMealTimingPatterns, [
		...cases<any>('extractMealTimingPatterns').map(
			(c) => [c.entries, c.timeZone ?? 'UTC'] as [any, string]
		),
		[[], 'UTC'],
		...times(36, () => [timed(), r.pick(zones)] as [any, string])
	]),
	frontLoading: record(computeCalorieFrontLoading, [
		...cases<any>('computeCalorieFrontLoading').map(
			(c) => [c.entries, c.timeZone ?? 'UTC', c.cutoffHour ?? 14] as [any, string, number]
		),
		[[], 'UTC', 14],
		...times(36, () => [timed(), r.pick(zones), r.pick([14, 14, 4, 20])] as [any, string, number])
	]),
	cycling: record(computeCalorieCycling, [
		...cases<any>('computeCalorieCycling').map((c) => [c.dailyNutrients] as [any]),
		[[]],
		[[{ date: 'a', calories: 0 }]],
		...times(40, () => [dayTotals()] as [any])
	]),
	weekday: record(computeWeekdayWeekendSplit, [
		...cases<any>('computeWeekdayWeekendSplit').map((c) => [c.dailyNutrients] as [any]),
		...times(40, () => [dayTotals()] as [any])
	]),
	diversity: record(computeFoodDiversity, [
		...cases<any>('computeFoodDiversity').map((c) => [c.entries] as [any]),
		[[]],
		...times(36, () => {
			const span = r.pick([3, 20, 60]);
			return [
				some(0, 50, () => ({
					date: day(span),
					foodId: r.pick([null, 'a', 'b', 'c', `f${r.int(30)}`]),
					recipeId: r.pick([null, null, 'a', 'x']),
					foodName: r.pick(['Müesli', 'muesli', 'Apfel'])
				}))
			] as [any];
		})
	]),
	distribution: record(distribution.computeProteinDistribution, [
		...cases<any>('computeProteinDistribution').map(
			(c) => [c.entries, c.threshold ?? 20] as [any, number]
		),
		[[], 20],
		[[{ date: '2026-01-01', mealType: 'a__b', protein: 0 }], 20],
		...times(40, () => [proteins(), r.pick([20, 28.400000000000002, 34])] as [any, number])
	]),
	threshold: record(distribution.proteinPerMealThreshold, [
		[null],
		[0],
		[-1],
		[50],
		[50.01],
		...times(60, () => [amount(150)] as [number])
	]),
	perDay: record(computeProteinPerDay, [
		...cases<any>('computeProteinPerDay').map(
			(c) =>
				[c.entries, c.bodyWeightKg ?? null, c.mealOrder ?? []] as [any, number | null, string[]]
		),
		[[], 70, []],
		...times(
			55,
			() =>
				[proteins(), r.pick([null, 0, -2, 71.3]), r.pick([[], ['Dinner', 'Lunch'], mealTypes])] as [
					any,
					number | null,
					string[]
				]
		)
	]),
	niacin: record(referenceIntake, [
		...fixtures(referenceFixture, 'referenceIntake').map(
			(c: any) => [c.nutrientKey, c.amount, c.protein] as [string, number, number]
		),
		...times(
			80,
			() =>
				[r.pick(['vitaminB3', 'iron']), r.pick([null, amount(20)]), amount(200)] as [
					string,
					number | null,
					number
				]
		)
	]),
	set: record(sets.nutrientReferenceSet, [
		...fixtures(referenceFixture, 'nutrientReferenceSet')
			.map((c: any) => [c.value] as [unknown])
			.filter((a) => typeof a[0] === 'string'),
		['us'],
		['ch'],
		['custom'],
		[''],
		['US']
	]),
	customValue: record(sets.customReferenceValue, [
		...sets.REFERENCE_KEYS.flatMap((key) => {
			const max = sets.customReferenceMax(key)!;
			return [
				[key, max],
				[key, max + 0.01]
			] as [string, unknown][];
		}),
		...times(
			100,
			() =>
				[r.pick([...sets.REFERENCE_KEYS, 'x']), r.pick([0, -1, 1, 1e9, '1', null])] as [
					string,
					unknown
				]
		)
	]),
	table: record(sets.nutrientReferenceTable, [
		['us', null],
		['ch', null],
		['custom', null],
		['custom', { iron: 20, sodium: 1500, fiber: 30, vitaminD: 0, x: 1 }],
		...times(12, () => [set(), custom()] as [string, any])
	]),
	reference: record(
		reference.nutrientReference,
		times(100, () => {
			const [entry, , , calories] = assess();
			return [entry, r.pick(['male', 'female'] as const), calories] as [
				any,
				'male' | 'female',
				number | null
			];
		})
	),
	assess: record(reference.assessAdequacy, [
		...[...fixtures(referenceFixture, 'nutrientReference'), ...cases<any>('assessAdequacy')].map(
			(c: any) =>
				[
					sets
						.nutrientReferenceTable(c.set ?? 'us', c.custom ?? null)
						.find((e) => e.nutrientKey === c.nutrientKey) ?? RDA_VALUES[0],
					c.intake,
					c.sex ?? c.biologicalSex ?? null,
					c.avgCalories ?? null
				] as [any, number, any, number | null]
		),
		...times(250, () => [...assess()] as [any, number, any, number | null])
	]),
	estimate: record(intakeEstimate, [
		...fixtures(intakeFixture, 'intakeEstimate').map(
			(c: any) => [c.days, c.supplemented] as [any, boolean]
		),
		...times(300, () => [intakeDays(), r.chance(0.5)] as [any, boolean])
	]),
	lowerBound: record(lowerBoundVerdict, [
		...fixtures(intakeFixture, 'lowerBoundVerdict').map(
			(c: any) => [c.verdict, c.type] as [any, any]
		),
		...['likely_adequate', 'above_limit', 'uncertain'].flatMap((v) =>
			['rda', 'ai', 'cdrr'].map((t) => [v, t] as [any, any])
		)
	]),
	p: record(stats.studentTwoSidedP, [
		...cases<any>('studentTwoSidedP').map((c) => [c.t, c.df] as [number, number]),
		[1, 0],
		[1, -3],
		[0, 5],
		[1e200, 3],
		[2, 0.5],
		[2, 1.5],
		...times(
			800,
			() =>
				[
					r.pick([r.next() * 4 - 2, r.next() * 40, r.next() / 100]),
					r.pick([1, 2, 1 + r.int(60), 1 + r.next() * 80, 400])
				] as [number, number]
		)
	]),
	t95: record(stats.studentT95, [
		...cases<any>('studentT95').map((c) => [c.df] as [number]),
		...times(60, (i) => [i + 1] as [number])
	]),
	welch: record(stats.welchTTest, [
		...cases<any>('welchTTest').map((c) => [c.a, c.b] as [number[], number[]]),
		[[1], [1, 2]],
		[
			[3, 3],
			[3, 3]
		],
		[
			[3, 3],
			[4, 4]
		],
		...times(
			300,
			() =>
				[some(2, 25, () => amount(3000)), some(2, 10, () => amount(3000))] as [number[], number[]]
		)
	]),
	measured: record(
		measuredWeights,
		times(60, () => [weightSeries(30, 20)] as [any])
	),
	calorieRange: record(
		calorieRange,
		times(
			200,
			() =>
				[
					r.pick([1100, 1200, 2345.6, 5000, 5001, 1500 + r.next() * 2000]),
					points(),
					r.pick([7700, 5930, 1800])
				] as [number, any, number]
		)
	),
	movingAverage: record(
		weightMovingAverage,
		cases<any>('weightMovingAverage').map((c) => [c.entries, c.windowDays ?? 7] as [any, number])
	),
	calculate: record(maintenance.calculateMaintenance, [
		...cases<any>('calculateMaintenance').map((c) => [c] as [any]),
		[{ weightChangeKg: 0, avgDailyCalories: 2000, days: 10 }],
		[{ weightChangeKg: 1, avgDailyCalories: -1, days: 10 }],
		[{ weightChangeKg: 1, avgDailyCalories: 2000, days: 0 }],
		...times(
			250,
			() =>
				[
					{
						weightChangeKg: fixed(r.next() * 8 - 4, r.pick([1, 3, 8])),
						avgDailyCalories: amount(3500),
						days: 1 + r.int(90),
						...(r.chance(0.5) ? { muscleRatio: r.pick([0, 1, 0.25, r.next()]) } : {})
					}
				] as [any]
		)
	]),
	smoothed: record(maintenance.smoothedWeightChange, [
		...cases<any>('smoothedWeightChange').map((c) => [c.weights, c.days] as [any, number]),
		...times(120, () => {
			const input = report();
			return [input.weights.length ? input.weights : [{ weightKg: 1 }], 1 + r.int(60)] as [
				any,
				number
			];
		})
	]),
	range: record(maintenance.maintenanceRange, [
		...cases<any>('maintenanceRange').map(
			(c) => [c.weights, c.maintenanceCalories, c.muscleRatio ?? 0.3] as [any, number, number]
		),
		...times(
			120,
			() =>
				[report().weights, r.pick([1000, 2400, 6000]), r.pick([0.3, 0, 0.7])] as [
					any,
					number,
					number
				]
		)
	]),
	report: record(maintenance.buildMaintenanceReport, [
		...[-500, 2000].flatMap((calories) =>
			['2026-01-11', 'x'].map(
				(endDate) =>
					[
						{
							entries: [
								{
									date: '2026-01-01',
									calories,
									protein: null,
									carbs: null,
									fat: null,
									fiber: null,
									servings: 1
								}
							],
							weights: [
								{ weightKg: 80, entryDate: '2026-01-01' },
								{ weightKg: 79, entryDate: '2026-01-11' }
							],
							fastingDays: [],
							startDate: '2026-01-01',
							endDate
						}
					] as [any]
			)
		),
		...times(60, () => [report()] as [any])
	]),
	average: record(averageTotals, [
		[[]],
		...times(30, () => [dayTotals().map(({ date: _date, ...rest }) => rest)] as [any])
	])
});
