import { getDayOfWeek, isValidIsoDate } from '$lib/utils/dates';
import {
	SCHEDULE_MAX_INTERVAL,
	formatScheduleRule,
	legacyScheduleFromRule,
	nextScheduleDay,
	supplementScheduleRule,
	type LegacySchedule,
	type ScheduleFrequency,
	type ScheduleRule,
	type ScheduledSupplement
} from '$lib/utils/supplement-schedule';

export type ScheduleEditorState = {
	freq: ScheduleFrequency;
	interval: number;
	weekdays: number[];
	monthDays: number[];
	startDate: string;
};

export type SchedulePayload = {
	scheduleRule: string;
	scheduleType: LegacySchedule['scheduleType'];
	scheduleDays?: number[];
	scheduleStartDate?: string;
};

export const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

const dayOfMonth = (day: string) => Number(day.slice(8, 10));

const intervalOf = (freq: ScheduleFrequency, interval: number) =>
	Number.isFinite(interval)
		? Math.min(SCHEDULE_MAX_INTERVAL[freq], Math.max(1, Math.round(interval)))
		: 1;

/**
 * The editor's state for a supplement (a new one when null): its resolved rule, or every day. The
 * weekday and day-of-month selections of a unit the supplement does not use start at today's, so
 * switching to it already holds one choice.
 */
export function initialScheduleState(
	supplement: (ScheduledSupplement & { scheduleStartDate?: string | null }) | null | undefined,
	today: string
): ScheduleEditorState {
	const rule = supplement ? supplementScheduleRule(supplement) : null;
	return {
		freq: rule?.freq ?? 'daily',
		interval: rule?.interval ?? 1,
		weekdays: rule?.weekdays.length ? [...rule.weekdays] : [getDayOfWeek(today)],
		monthDays: rule?.monthDays.length ? [...rule.monthDays] : [dayOfMonth(today)],
		startDate: supplement?.scheduleStartDate ?? today
	};
}

/** The unit changes and the interval stays within that unit's bound (52 weeks, 12 months). */
export function setScheduleFrequency(
	state: ScheduleEditorState,
	freq: ScheduleFrequency
): ScheduleEditorState {
	return { ...state, freq, interval: intervalOf(freq, state.interval) };
}

export function setScheduleInterval(
	state: ScheduleEditorState,
	interval: number
): ScheduleEditorState {
	return { ...state, interval: intervalOf(state.freq, interval) };
}

const toggled = (list: number[], value: number) =>
	list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export function toggleScheduleWeekday(
	state: ScheduleEditorState,
	day: number
): ScheduleEditorState {
	return { ...state, weekdays: toggled(state.weekdays, day) };
}

export function toggleScheduleMonthDay(
	state: ScheduleEditorState,
	day: number
): ScheduleEditorState {
	return { ...state, monthDays: toggled(state.monthDays, day) };
}

/** The rule the editor describes, or null while a weekly or monthly one has no day chosen. */
export function ruleFromScheduleState(state: ScheduleEditorState): ScheduleRule | null {
	const interval = intervalOf(state.freq, state.interval);
	if (state.freq === 'weekly') {
		return state.weekdays.length > 0
			? { freq: 'weekly', interval, weekdays: [...state.weekdays], monthDays: [] }
			: null;
	}
	if (state.freq === 'monthly') {
		return state.monthDays.length > 0
			? { freq: 'monthly', interval, weekdays: [], monthDays: [...state.monthDays] }
			: null;
	}
	return { freq: 'daily', interval, weekdays: [], monthDays: [] };
}

/** Whether the day-of-month choice includes a day some months do not have (29, 30, 31). */
export function skipsShortMonths(state: ScheduleEditorState): boolean {
	return state.freq === 'monthly' && state.monthDays.some((day) => day >= 29);
}

/** The start date only anchors a cycle longer than one unit, so only then it is chosen and sent. */
export function usesStartDate(state: ScheduleEditorState): boolean {
	return intervalOf(state.freq, state.interval) > 1;
}

/** Whether the editor can be saved: a complete rule, and a real start date when one is used. */
export function scheduleStateValid(state: ScheduleEditorState): boolean {
	return (
		ruleFromScheduleState(state) !== null &&
		(!usesStartDate(state) || isValidIsoDate(state.startDate))
	);
}

/**
 * What the form sends: the rule, the legacy fields it maps to (older servers and the local
 * checklist read those), and the start date when it matters. Null while the rule is incomplete.
 */
export function schedulePayload(state: ScheduleEditorState): SchedulePayload | null {
	const rule = ruleFromScheduleState(state);
	if (!rule || !scheduleStateValid(state)) return null;
	const legacy = legacyScheduleFromRule(rule);
	return {
		scheduleRule: formatScheduleRule(rule),
		scheduleType: legacy.scheduleType,
		...(legacy.scheduleDays ? { scheduleDays: legacy.scheduleDays } : {}),
		...(usesStartDate(state) ? { scheduleStartDate: state.startDate } : {})
	};
}

/** The first day on or after `from` the schedule is due, or null. */
export function nextScheduleDue(state: ScheduleEditorState, from: string): string | null {
	return nextScheduleDay(ruleFromScheduleState(state), state.startDate, from);
}
