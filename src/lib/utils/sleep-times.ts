import { shiftDate } from './dates';

const minutesOf = (time: string): number => {
	const [hours, minutes] = time.split(':').map(Number);
	return hours * 60 + minutes;
};

const toInstant = (isoDate: string, time: string): string =>
	new Date(`${isoDate}T${time}`).toISOString();

/**
 * A night is dated by the morning it ends. Without a wake time the duration
 * decides whether the bedtime was the evening before.
 */
export const resolveSleepTimes = (
	entryDate: string,
	bedtime: string,
	wakeTime: string,
	durationMinutes: number
): { bedtime: string | null; wakeTime: string | null } => {
	const wake = wakeTime ? toInstant(entryDate, wakeTime) : null;
	if (!bedtime) return { bedtime: null, wakeTime: wake };
	const dayBefore = wakeTime
		? minutesOf(bedtime) >= minutesOf(wakeTime)
		: minutesOf(bedtime) + durationMinutes >= 24 * 60;
	return {
		bedtime: toInstant(dayBefore ? shiftDate(entryDate, -1) : entryDate, bedtime),
		wakeTime: wake
	};
};
