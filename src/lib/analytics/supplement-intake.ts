import type { ReferenceType } from './constants.generated';
import type { AdequacyVerdict } from './nutrient-reference';

export type IntakeDay = {
	/** What the day's entries add up to for the nutrient; null when none carried a value. */
	value: number | null;
	/** Whether enough of the day's food carried a value for the amount to stand for the day. */
	measured: boolean;
};

export type IntakeEstimate = {
	avg: number;
	/** The days `avg` is over. */
	days: number;
	/** The real intake is at least `avg`: some of the food carried no value. */
	lowerBound: boolean;
};

/**
 * The mean daily intake of one nutrient, or null when nothing can be said about it.
 *
 * Only days whose food mostly carries a value are averaged: a day without one is unknown, not
 * zero. A supplement has no calories, so it never makes a day count, however much it brings.
 * What it brings was taken all the same: once one carried the nutrient (`supplemented`), the
 * intake is at least everything known over every logged day, and that floor replaces an average
 * it exceeds or that does not exist.
 */
export function intakeEstimate(days: IntakeDay[], supplemented: boolean): IntakeEstimate | null {
	const measured = days.flatMap((day) => (day.measured && day.value !== null ? [day.value] : []));
	const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
	const avg = measured.length > 0 ? sum(measured) / measured.length : null;
	if (supplemented && days.length > 0) {
		const floor = sum(days.map((day) => day.value ?? 0)) / days.length;
		if (avg === null || floor > avg) return { avg: floor, days: days.length, lowerBound: true };
	}
	return avg === null ? null : { avg, days: measured.length, lowerBound: false };
}

/** What a verdict on a lower bound is worth: reaching a target or a limit holds, being below says nothing. */
export function lowerBoundVerdict(verdict: AdequacyVerdict, type: ReferenceType): AdequacyVerdict {
	const reached = type === 'cdrr' ? 'above_limit' : 'likely_adequate';
	return verdict === reached ? verdict : 'no_conclusion';
}
