/** More than any set, hold or run has; the server refuses a workout with much larger numbers. */
export const LARGEST_NUMBER = 2000;
export const LONGEST_KM = 1000;

/** A typed number within what a workout can hold. Only extra weight may be negative. */
export const typedNumber = <T extends number | null>(
	value: T,
	{ largest = LARGEST_NUMBER, signed = false } = {}
): T =>
	(value === null ? null : Math.min(largest, Math.max(signed ? -largest / 2 : 0, value))) as T;
