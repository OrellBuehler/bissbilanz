export const MIN_LOGGED_DAYS = 60;
export const MIN_EARLIER_DAYS = 30;

export const HABITS = {
	water: 40,
	sleep: 40,
	supplements: 30,
	fasting: 15,
	weight: 12
} as const;

export type Habit = keyof typeof HABITS;

export const MIN_ACTIVE_WEEKS = 8;
export const MIN_WEEK_SHARE = 0.25;

const weekOf = (day: number) => Math.floor(day / 7);

export function isHabit(habit: Habit, days: Iterable<number>, diaryWeeks: number): boolean {
	const distinct = new Set(days);
	const weeks = new Set([...distinct].map(weekOf));
	return (
		distinct.size >= HABITS[habit] &&
		weeks.size >= Math.max(MIN_ACTIVE_WEEKS, Math.ceil(diaryWeeks * MIN_WEEK_SHARE))
	);
}

export const activeWeeks = (days: Iterable<number>): number => new Set([...days].map(weekOf)).size;
