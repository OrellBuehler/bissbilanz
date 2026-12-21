export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly';

export type ScheduleRule = {
	freq: ScheduleFrequency;
	interval: number;
	weekdays: number[];
	monthDays: number[];
};

export type LegacySchedule = {
	scheduleType: 'daily' | 'every_other_day' | 'weekly' | 'specific_days';
	scheduleDays: number[] | null;
};

export const SCHEDULE_RULE_MAX_LENGTH = 120;
export const SCHEDULE_MAX_INTERVAL: Record<ScheduleFrequency, number> = {
	daily: 365,
	weekly: 52,
	monthly: 12
};
export const SCHEDULE_LAST_DAY = -1;
export const SCHEDULE_HORIZON_DAYS = 400;

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const FREQ: Record<string, ScheduleFrequency> = {
	DAILY: 'daily',
	WEEKLY: 'weekly',
	MONTHLY: 'monthly'
};

const mondayFirst = (a: number, b: number) => ((a + 6) % 7) - ((b + 6) % 7);
const monthDayOrder = (a: number, b: number) =>
	(a === SCHEDULE_LAST_DAY ? 32 : a) - (b === SCHEDULE_LAST_DAY ? 32 : b);

const wholeNumber = (text: string): number | null =>
	/^-?\d{1,4}$/.test(text) ? Number(text) : null;

export function parseScheduleRule(text: string | null | undefined): ScheduleRule | null {
	if (typeof text !== 'string' || text.length > SCHEDULE_RULE_MAX_LENGTH) return null;
	const body = text
		.trim()
		.toUpperCase()
		.replace(/^RRULE:/, '');
	if (body === '') return null;

	const parts = new Map<string, string>();
	for (const part of body.split(';')) {
		const at = part.indexOf('=');
		if (at <= 0) return null;
		const key = part.slice(0, at).trim();
		const value = part.slice(at + 1).trim();
		if (value === '' || parts.has(key)) return null;
		parts.set(key, value);
	}

	const freq = FREQ[parts.get('FREQ') ?? ''];
	if (!freq) return null;
	parts.delete('FREQ');

	let interval = 1;
	if (parts.has('INTERVAL')) {
		const parsed = wholeNumber(parts.get('INTERVAL')!);
		if (parsed === null || parsed < 1 || parsed > SCHEDULE_MAX_INTERVAL[freq]) return null;
		interval = parsed;
		parts.delete('INTERVAL');
	}

	let weekdays: number[] = [];
	if (parts.has('BYDAY')) {
		if (freq !== 'weekly') return null;
		const days = parts
			.get('BYDAY')!
			.split(',')
			.map((d) => BYDAY.indexOf(d.trim()));
		if (days.includes(-1)) return null;
		weekdays = [...new Set(days)].sort(mondayFirst);
		parts.delete('BYDAY');
	}

	let monthDays: number[] = [];
	if (parts.has('BYMONTHDAY')) {
		if (freq !== 'monthly') return null;
		const days = parts
			.get('BYMONTHDAY')!
			.split(',')
			.map((d) => wholeNumber(d.trim()));
		if (days.some((d) => d === null || !(d === SCHEDULE_LAST_DAY || (d >= 1 && d <= 31)))) {
			return null;
		}
		monthDays = [...new Set(days as number[])].sort(monthDayOrder);
		parts.delete('BYMONTHDAY');
	}

	if (parts.size > 0) return null;
	if (freq === 'weekly' && weekdays.length === 0) return null;
	if (freq === 'monthly' && monthDays.length === 0) return null;
	return { freq, interval, weekdays, monthDays };
}

export function formatScheduleRule(rule: ScheduleRule): string {
	const parts = [`FREQ=${rule.freq.toUpperCase()}`];
	if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
	if (rule.freq === 'weekly') {
		parts.push(
			`BYDAY=${[...rule.weekdays]
				.sort(mondayFirst)
				.map((d) => BYDAY[d])
				.join(',')}`
		);
	}
	if (rule.freq === 'monthly') {
		parts.push(`BYMONTHDAY=${[...rule.monthDays].sort(monthDayOrder).join(',')}`);
	}
	return parts.join(';');
}

export function normalizeScheduleRule(text: string | null | undefined): string | null {
	const rule = parseScheduleRule(text);
	return rule ? formatScheduleRule(rule) : null;
}

export function scheduleRuleFromLegacy(
	scheduleType: string,
	scheduleDays: number[] | null | undefined
): ScheduleRule | null {
	switch (scheduleType) {
		case 'daily':
			return { freq: 'daily', interval: 1, weekdays: [], monthDays: [] };
		case 'every_other_day':
			return { freq: 'daily', interval: 2, weekdays: [], monthDays: [] };
		case 'weekly':
		case 'specific_days': {
			const days = [...new Set(scheduleDays ?? [])].filter(
				(d) => Number.isInteger(d) && d >= 0 && d <= 6
			);
			if (days.length === 0) return null;
			return { freq: 'weekly', interval: 1, weekdays: days.sort(mondayFirst), monthDays: [] };
		}
		default:
			return null;
	}
}

export function legacyScheduleFromRule(rule: ScheduleRule): LegacySchedule {
	if (rule.freq === 'weekly') {
		return {
			scheduleType: 'specific_days',
			scheduleDays: [...rule.weekdays].sort((a, b) => a - b)
		};
	}
	if (rule.freq === 'daily' && rule.interval === 2) {
		return { scheduleType: 'every_other_day', scheduleDays: null };
	}
	return { scheduleType: 'daily', scheduleDays: null };
}

export type ScheduledSupplement = {
	scheduleRule?: string | null;
	scheduleType: string;
	scheduleDays: number[] | null;
};

export function supplementScheduleRule(supplement: ScheduledSupplement): ScheduleRule | null {
	return (
		parseScheduleRule(supplement.scheduleRule) ??
		scheduleRuleFromLegacy(supplement.scheduleType, supplement.scheduleDays)
	);
}

/** The canonical text of the rule a supplement follows (see supplementScheduleRule), or null. */
export function resolvedScheduleRule(supplement: ScheduledSupplement): string | null {
	const rule = supplementScheduleRule(supplement);
	return rule ? formatScheduleRule(rule) : null;
}

type Day = { year: number; month: number; day: number; epochDay: number };

function parseDay(text: string | null | undefined): Day | null {
	const match = typeof text === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) : null;
	if (!match) return null;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	return { year, month, day, epochDay: Math.floor(date.getTime() / 86400000) };
}

const floorMod = (value: number, modulus: number) => ((value % modulus) + modulus) % modulus;
const weekIndex = (epochDay: number) => Math.floor((epochDay + 3) / 7);
const daysInMonth = (year: number, month: number) =>
	new Date(Date.UTC(year, month, 0)).getUTCDate();

export function isScheduleDue(
	rule: ScheduleRule | null,
	startDate: string | null | undefined,
	day: string
): boolean {
	if (!rule) return false;
	const on = parseDay(day);
	if (!on) return false;
	const start = parseDay(startDate);
	const inCycle = (elapsed: (from: Day) => number) =>
		rule.interval === 1 || !start || floorMod(elapsed(start), rule.interval) === 0;

	switch (rule.freq) {
		case 'daily':
			return inCycle((from) => on.epochDay - from.epochDay);
		case 'weekly':
			return (
				rule.weekdays.includes(floorMod(on.epochDay + 4, 7)) &&
				inCycle((from) => weekIndex(on.epochDay) - weekIndex(from.epochDay))
			);
		case 'monthly': {
			const last = on.day === daysInMonth(on.year, on.month);
			return (
				(rule.monthDays.includes(on.day) || (last && rule.monthDays.includes(SCHEDULE_LAST_DAY))) &&
				inCycle((from) => on.year * 12 + on.month - (from.year * 12 + from.month))
			);
		}
	}
}

export function isSupplementScheduledOn(
	supplement: ScheduledSupplement & { scheduleStartDate: string | null },
	day: string
): boolean {
	return isScheduleDue(supplementScheduleRule(supplement), supplement.scheduleStartDate, day);
}

export function nextScheduleDay(
	rule: ScheduleRule | null,
	startDate: string | null | undefined,
	from: string
): string | null {
	const first = parseDay(from);
	if (!rule || !first) return null;
	for (let offset = 0; offset <= SCHEDULE_HORIZON_DAYS; offset++) {
		const day = new Date((first.epochDay + offset) * 86400000).toISOString().slice(0, 10);
		if (isScheduleDue(rule, startDate, day)) return day;
	}
	return null;
}
