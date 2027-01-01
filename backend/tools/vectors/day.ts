// Run from the repository root:
//   bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/day.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as activity from '../../../src/lib/utils/activity-goals';
import * as fasting from '../../../src/lib/utils/fasting';
import * as hero from '../../../src/lib/utils/today-hero';
import * as widgets from '../../../src/lib/utils/widget-order';
import * as kinds from '../../../src/lib/server/ai-task-kinds';
import { randomizer, record, write } from './lib';

const r = randomizer();
const times = <T>(n: number, make: () => T) => Array.from({ length: n }, make);
const fixtures = (file: string, fn: string): any[] =>
	JSON.parse(
		readFileSync(join(import.meta.dir, '../../../tests/fixtures/shared', file), 'utf8')
	).cases.filter((c: any) => c.fn === fn);

const amount = () =>
	r.pick([0, -1, 0.4, 0.5, 1, 99.5, 333, 1234.5, 2000, 2000.4, 2000.5, r.next() * 4000]);
const percent = () => r.pick([0, 1, 33, 50, 100]);
const goals = () => ({
	calorieGoal: amount(),
	proteinGoal: amount() / 10,
	carbGoal: amount() / 7,
	fatGoal: amount() / 30,
	fiberGoal: amount() / 60,
	sodiumGoal: r.pick([null, 2300])
});

const options = (i: any) => ({ enabled: i.enabled, creditPercent: i.creditPercent });
const adjust = [
	...['goal-rules.json', 'generated-goal-rules.json']
		.flatMap((file) => fixtures(file, 'adjustGoalsForActivity'))
		.map((c) => [c.input.goals, c.input.activityCalories, options(c.input)]),
	...times(300, () => [
		r.chance(0.05) ? null : goals(),
		r.pick([null, amount()]),
		{ enabled: r.chance(0.8), creditPercent: percent() }
	])
];
const calorieGoal = [
	...fixtures('goal-rules.json', 'adjustCalorieGoalForActivity').map((c) => [
		c.input.calorieGoal,
		c.input.activityCalories,
		options(c.input)
	]),
	...times(100, () => [
		r.pick([null, amount()]),
		r.pick([null, amount()]),
		{ enabled: r.chance(0.8), creditPercent: percent() }
	])
];

const mode = () => r.pick([null, '', 'remaining', 'eaten', 'budget', 'Eaten', 'x']);
/** The key order of the Go struct; the objects of the original differ between the branches. */
const todayHero = (input: Parameters<typeof hero.todayHero>[0]) => {
	const h = hero.todayHero(input);
	const { eaten, goal, over, progress, activityNote, figure, label, tone } = h;
	const { leftCaption, rightCaption } = h;
	return {
		eaten,
		goal,
		over,
		progress,
		activityNote,
		figure,
		label,
		tone,
		leftCaption,
		rightCaption
	};
};

const keys = [
	...widgets.normalizeSectionOrder([]),
	'favorites',
	'daylog',
	'day-properties',
	'training',
	'nope'
];
const order = () => r.list(20, () => r.pick(keys));
const orders = [
	[],
	...widgets.DEFAULT_SECTION_ORDERS,
	['daylog'],
	['day-properties', 'chart'],
	['chart', 'water', 'day-properties', 'daylog'],
	...times(300, order)
].map((o) => [o]);

const hour = 3_600_000;
const base = Date.parse('2026-03-28T12:00:00Z');
const ms = () => base + r.pick([0, -1, 1, 59_999, 60_000, hour * 16, r.int(hour * 400)]) - hour;
const hours = () => r.pick([-3, 0, 0.5, 1, 14, 16, 16.5, 18, 20, 24, 36, 48, 168, 400]);
const instant = () =>
	r.pick([
		'nope',
		'2026-03-28T23:30:00Z',
		'2026-03-29T03:30:00+02:00',
		'2026-10-24T22:00:00.000Z',
		'2026-10-25T23:00:00Z',
		new Date(ms()).toISOString(),
		new Date(base + r.int(hour * 200)).toISOString()
	]);
const fast = () => ({ id: 'f', startedAt: instant(), endedAt: instant(), targetHours: hours() });
const zone = () =>
	r.pick([
		'UTC',
		'Europe/Zurich',
		'America/St_Johns',
		'Pacific/Apia',
		'Pacific/Kiritimati',
		'No/Zone'
	]);
const date = () => r.pick(['2026-03-28', '2026-03-29', '2026-10-25', '2026-04-02']);

write('day', {
	adjust: record(activity.adjustGoalsForActivity, adjust as never),
	calorieGoal: record(activity.adjustCalorieGoalForActivity, calorieGoal as never),
	options: record(activity.activityAdjustmentOptions, [
		[null],
		[{}],
		[{ activityGoalAdjustment: null, activityCreditPercent: null }],
		[{ activityGoalAdjustment: true }],
		[{ activityGoalAdjustment: false, activityCreditPercent: 0 }],
		[{ activityGoalAdjustment: true, activityCreditPercent: 50 }]
	]),
	hero: record(todayHero, [
		...fixtures('today-hero.json', 'todayHero').map((c) => [c.input] as never),
		...times(
			400,
			() =>
				[
					{
						mode: mode(),
						eaten: amount(),
						goal: r.pick([null, amount()]),
						activityBonus: r.pick([0, 250])
					}
				] as never
		)
	]),
	order: record(widgets.normalizeSectionOrder, orders as never),
	today: record(widgets.todaySectionOrder, orders as never),
	protocol: record(
		fasting.protocolForHours,
		[16, 18, 20, 24, 14, 0, 16.5].map((h) => [h] as [number])
	),
	clampHours: record(
		fasting.clampTargetHours,
		times(40, () => [hours()] as [number])
	),
	clampStart: record(
		fasting.clampStart,
		times(20, () => [ms(), ms()] as [number, number])
	),
	progress: record(
		fasting.fastProgress,
		times(200, () => [ms(), ms(), hours()] as [number, number, number])
	),
	duration: record(
		fasting.formatDuration,
		times(100, () => [r.pick([-hour, 0, 29_999, 30_000, r.int(hour * 300)])] as [number])
	),
	clock: record(
		fasting.formatClock,
		times(100, () => [r.pick([-hour, 0, 999, 1000, r.int(hour * 300)])] as [number])
	),
	toInput: record(
		fasting.toDateTimeInput,
		times(40, () => [ms()] as [number])
	),
	fromInput: record(
		fasting.fromDateTimeInput,
		['2026-03-28T23:30', '2026-03-28', 'nope', '', '2026-02-30T10:00'].map((s) => [s] as [string])
	),
	minutes: record(
		fasting.durationMinutes,
		times(100, () => [instant(), instant()] as [string, string])
	),
	reached: record(
		fasting.fastReachedTarget,
		times(100, () => [fast()] as const as never)
	),
	localDate: record(fasting.localDateOf, [
		...times(100, () => [ms(), zone()] as [number, string]),
		// Years before the common era are written without their era.
		...['0000-06-01', '-000001-06-01', '0001-01-01', '0999-03-05', '+012000-03-05'].map(
			(date) => [Date.parse(date + 'T00:00:00Z'), 'America/New_York'] as [number, string]
		)
	]),
	dates: record(
		fasting.fastLocalDates,
		times(300, () => [fast(), zone()] as never)
	),
	overlaps: record(
		fasting.fastOverlapsDate,
		times(150, () => [fast(), date(), zone()] as never)
	),
	onDate: record(
		fasting.fastsOnDate,
		times(150, () => [r.list(4, fast), date(), zone()] as never)
	),
	summary: record(
		fasting.summarizeFasts,
		times(150, () => [r.list(5, fast), base + r.pick([0, hour * 24 * 7, hour * 200])] as never)
	)
});

write('contract', {
	processor: record(
		kinds.legacyAiTaskProcessor,
		['claude', 'assistant', 'device', ''].map((v) => [v] as [string])
	),
	processedBy: record(
		kinds.legacyProcessedBy,
		['claude', 'assistant', null].map((v) => [v] as [string | null])
	)
});
