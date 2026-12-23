import { type ConfidenceLevel, getConfidenceLevel } from './correlation';
import { circularMedianMinutes, localMinutesOfDay } from './local-time';
import { welchTTest, mean, median } from './stats';
import {
	CAFFEINE_BEDTIME_NIGHTS,
	CAFFEINE_DEFAULT_BEDTIME_MINUTES,
	CAFFEINE_STEPS
} from './constants.generated';

export type DoseCutoff = {
	/** Largest dose in mg the cutoff is for; null for anything above the last step. */
	maxMg: number | null;
	/** Local minutes of the day, wrapping at midnight. */
	cutoffMinutes: number;
};

export type CaffeineSleepResult = {
	/** A personal cutoff, only when the split survives a multiplicity-corrected test. */
	estimatedCutoffHour: number | null;
	/** Median local bedtime in minutes of the day, or the assumed one. */
	bedtimeMinutes: number;
	/** True when no night has a bedtime and `bedtimeMinutes` is the default 23:00. */
	bedtimeAssumed: boolean;
	/**
	 * What the literature allows by dose, counted back from the bedtime: 100 mg up
	 * to 4 h before bed did not disturb sleep, 400 mg did even 12 h before
	 * (Gardiner 2025). The step between is an estimate, near the ~9 h a
	 * meta-analysis gives for a cup of coffee (Gardiner 2023).
	 */
	doseCutoffs: DoseCutoff[];
	/** Median mg of each day's last timed caffeine entry, whole mg; null without one. */
	usualDoseMg: number | null;
	/** The `doseCutoffs` time for `usualDoseMg`; null without one. */
	usualCutoffMinutes: number | null;
	/** Bonferroni-corrected p-value of the best split, null when nothing was testable. */
	pValue: number | null;
	/** Number of candidate cutoffs that had enough nights on both sides to test. */
	comparisons: number;
	hourlyImpact: { hour: number; avgQuality: number; avgDuration: number; count: number }[];
	confidence: ConfidenceLevel;
	sampleSize: number;
};

const MIN_NIGHTS_PER_SIDE = 5;
const MIN_QUALITY_DELTA = 0.5;
const SIGNIFICANCE = 0.05;

function getNextDate(dateStr: string): string {
	const [year, month, day] = dateStr.split('-').map(Number);
	const d = new Date(Date.UTC(year, month - 1, day + 1));
	return d.toISOString().slice(0, 10);
}

/**
 * Buckets nights by the hour of the day's last caffeine and scans cutoffs
 * 12:00–20:00 for the split with the strongest quality drop. Nine candidate
 * split points searched for a maximum is a maximally-selected statistic, so
 * the winner's Welch p-value is Bonferroni-corrected over the candidates that
 * were actually testable before it may replace the dose-based times.
 *
 * Those need no test: they count back from the bedtime (the median of the last
 * CAFFEINE_BEDTIME_NIGHTS nights that have one) by the hours the dose needs.
 */
export function computeCaffeineSleepCutoff(
	caffeineEntries: { date: string; eatenAt: string | null; caffeine: number }[],
	sleepData: {
		date: string;
		sleepQuality: number | null;
		sleepDurationMinutes: number | null;
		bedtime?: string | null;
	}[],
	timeZone: string
): CaffeineSleepResult {
	const sleepByDate = new Map<string, { quality: number; duration: number }>();
	const bedtimeByDate = new Map<string, number>();
	for (const s of sleepData) {
		const bedtime = s.bedtime ? localMinutesOfDay(s.bedtime, timeZone) : null;
		if (bedtime !== null) bedtimeByDate.set(s.date, bedtime);
		if (s.sleepQuality !== null && s.sleepDurationMinutes !== null) {
			sleepByDate.set(s.date, { quality: s.sleepQuality, duration: s.sleepDurationMinutes });
		}
	}

	// Of two entries at the same minute the larger one counts, whatever their order.
	const lastCaffeineByDate = new Map<string, { minutes: number; caffeine: number }>();
	for (const entry of caffeineEntries) {
		if (!entry.eatenAt || entry.caffeine <= 0) continue;
		const minutes = localMinutesOfDay(entry.eatenAt, timeZone);
		if (minutes === null) continue;
		const existing = lastCaffeineByDate.get(entry.date);
		if (
			existing === undefined ||
			minutes > existing.minutes ||
			(minutes === existing.minutes && entry.caffeine > existing.caffeine)
		) {
			lastCaffeineByDate.set(entry.date, { minutes, caffeine: entry.caffeine });
		}
	}

	const hourBuckets = new Map<number, { quality: number[]; duration: number[] }>();
	for (const [date, last] of lastCaffeineByDate) {
		const lastHour = Math.floor(last.minutes / 60);
		const nextDate = getNextDate(date);
		const sleep = sleepByDate.get(nextDate);
		if (!sleep) continue;

		if (!hourBuckets.has(lastHour)) hourBuckets.set(lastHour, { quality: [], duration: [] });
		hourBuckets.get(lastHour)!.quality.push(sleep.quality);
		hourBuckets.get(lastHour)!.duration.push(sleep.duration);
	}

	const sortedBuckets = [...hourBuckets.entries()].sort(([a], [b]) => a - b);
	const hourlyImpact = sortedBuckets.map(([hour, { quality, duration }]) => ({
		hour,
		avgQuality: mean(quality),
		avgDuration: mean(duration),
		count: quality.length
	}));

	const sampleSize = hourlyImpact.reduce((s, h) => s + h.count, 0);

	let comparisons = 0;
	let bestCandidate: number | null = null;
	let bestP = 1;

	for (let candidate = 12; candidate <= 20; candidate++) {
		const before = sortedBuckets.filter(([hour]) => hour < candidate).flatMap(([, b]) => b.quality);
		const after = sortedBuckets.filter(([hour]) => hour >= candidate).flatMap(([, b]) => b.quality);
		if (before.length < MIN_NIGHTS_PER_SIDE || after.length < MIN_NIGHTS_PER_SIDE) continue;

		comparisons++;
		const delta = mean(before) - mean(after);
		if (delta <= MIN_QUALITY_DELTA) continue;

		const { pValue } = welchTTest(before, after);
		if (pValue < bestP) {
			bestP = pValue;
			bestCandidate = candidate;
		}
	}

	const correctedP = comparisons > 0 ? Math.min(1, bestP * comparisons) : null;
	const estimatedCutoffHour =
		bestCandidate !== null && correctedP !== null && correctedP < SIGNIFICANCE
			? bestCandidate
			: null;

	const latestBedtimes = [...bedtimeByDate]
		.sort(([a], [b]) => (a < b ? 1 : -1))
		.slice(0, CAFFEINE_BEDTIME_NIGHTS)
		.map(([, minutes]) => minutes);
	const medianBedtime = circularMedianMinutes(latestBedtimes);
	const bedtimeMinutes = medianBedtime ?? CAFFEINE_DEFAULT_BEDTIME_MINUTES;
	const doseCutoffs = CAFFEINE_STEPS.map(({ maxMg, hours }) => ({
		maxMg,
		cutoffMinutes: (bedtimeMinutes - hours * 60 + 1440) % 1440
	}));

	const medianDose = median([...lastCaffeineByDate.values()].map((last) => last.caffeine));
	const usualDoseMg = medianDose === null ? null : Math.round(medianDose);
	const usualCutoff =
		usualDoseMg === null
			? undefined
			: doseCutoffs.find(({ maxMg }) => maxMg === null || usualDoseMg <= maxMg);

	return {
		estimatedCutoffHour,
		bedtimeMinutes,
		bedtimeAssumed: medianBedtime === null,
		doseCutoffs,
		usualDoseMg,
		usualCutoffMinutes: usualCutoff?.cutoffMinutes ?? null,
		pValue: correctedP,
		comparisons,
		hourlyImpact,
		confidence: getConfidenceLevel(sampleSize),
		sampleSize
	};
}
