export const RECAP_VERSION = 1;

export type DayIndex = number;

export type RecapTypeKey = 'clockwork' | 'explorer' | 'loyalist' | 'cook' | 'weekender';

export type RecapReason =
	| { kind: 'punctual'; meal: string; percent: number; minute: number }
	| { kind: 'explorer'; foods: number }
	| { kind: 'loyalist'; percent: number }
	| { kind: 'cook'; percent: number }
	| { kind: 'weekender'; percent: number; more: boolean }
	| { kind: 'topFood'; percent: number; name: string }
	| { kind: 'streak'; days: number };

export type Recap = {
	version: number;
	year: number;
	days: {
		logged: number;
		total: number;
		map: string;
		streak: { days: number; from: DayIndex; to: DayIndex };
	};
	meals: number;
	energy: { calories: number; average: number };
	macros: { protein: number; carbs: number; fat: number; fiber: number };
	foods: {
		items: { name: string; count: number; weeks: number[] }[];
		overtook: { name: string; month: number } | null;
	} | null;
	clock: {
		points: [DayIndex, number, number][];
		meals: { meal: string; count: number; minute: number; spread: number }[];
		punctual: number | null;
	} | null;
	newFoods: {
		kind: 'new' | 'different';
		total: number;
		months: number[];
		peakMonth: number;
		examples: string[];
	} | null;
	feast: {
		day: DayIndex;
		calories: number;
		items: { name: string | null; calories: number }[];
		daily: number[];
	} | null;
	water: {
		totalMl: number;
		averageMl: number;
		days: number;
		goalDays: number;
		goalMl: number;
		weeks: (number | null)[];
	} | null;
	fasting: {
		count: number;
		hours: number;
		longest: { day: DayIndex; hours: number };
		averageHours: number;
		fasts: [DayIndex, number][];
	} | null;
	supplements: {
		taken: number;
		days: number;
		items: { name: string; days: number }[];
		streak: number;
	} | null;
	sleep: {
		nights: number;
		totalMinutes: number;
		averageMinutes: number;
		weekendExtraMinutes: number | null;
		longest: { day: DayIndex; minutes: number };
		bars: [DayIndex, number][];
		bedtime: number | null;
		wakeTime: number | null;
	} | null;
	weight: {
		fromKg: number;
		toKg: number;
		changeKg: number;
		fromMonth: number;
		points: [DayIndex, number][];
		eaten: number | null;
		burned: number | null;
	} | null;
	type: { key: RecapTypeKey; reasons: RecapReason[] };
};
