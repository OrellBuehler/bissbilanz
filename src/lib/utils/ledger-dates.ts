import { getLocale } from '$lib/paraglide/runtime';
import { shiftDate, today } from '$lib/utils/dates';
import * as m from '$lib/paraglide/messages';

/**
 * Every date and time the app prints, in the app language (not the browser
 * region): "Monday, 30 Nov" / "Montag, 30. Nov.", 24-hour clock times, the year
 * only outside the current year. Same rules as the mobile apps.
 */
export const appLocale = (): string => (getLocale() === 'de' ? 'de-DE' : 'en-GB');

const parseIso = (iso: string): Date => {
	const [year, month, day] = iso.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day));
};

export function headerDayLabel(iso: string, now: Date = new Date()): string {
	const date = parseIso(iso);
	const sameYear = date.getUTCFullYear() === now.getFullYear();
	const weekday = new Intl.DateTimeFormat(appLocale(), {
		weekday: 'long',
		timeZone: 'UTC'
	}).format(date);
	const day = new Intl.DateTimeFormat(appLocale(), {
		day: 'numeric',
		month: 'short',
		...(sameYear ? {} : { year: 'numeric' }),
		timeZone: 'UTC'
	}).format(date);
	return `${weekday}, ${day}`;
}

/** "24 – 30 Nov", "2 Nov – 1 Dec" for an inclusive ISO range. */
export function rangeLabel(startIso: string, endIso: string): string {
	const formatter = new Intl.DateTimeFormat(appLocale(), {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	return formatter.formatRange(parseIso(startIso), parseIso(endIso));
}

/** A short day label for rows: "Mon 30 Nov" / "Mo., 30. Nov.". */
export function shortDayLabel(iso: string): string {
	return new Intl.DateTimeFormat(appLocale(), {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(parseIso(iso));
}

/** "15 Mar" / "15. März": a day as a screen title when it is not today. */
export function shortDate(iso: string): string {
	return new Intl.DateTimeFormat(appLocale(), {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(parseIso(iso));
}

/**
 * A day in a row or a sentence: "Today", "Yesterday", "Tomorrow", otherwise
 * "Mon 30 Nov" / "Mo., 30. Nov.".
 */
export function dayLabel(iso: string): string {
	const now = today();
	if (iso === now) return m.dashboard_today();
	if (iso === shiftDate(now, -1)) return m.dashboard_yesterday();
	if (iso === shiftDate(now, 1)) return m.dashboard_tomorrow();
	return shortDayLabel(iso);
}

/** A clock time on the device's clock, always 24-hour: "07:05". */
export function timeLabel(instant: string | Date): string {
	return new Intl.DateTimeFormat(appLocale(), {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(typeof instant === 'string' ? new Date(instant) : instant);
}

/** A moment with its day: "30 Nov 2026, 07:05" / "30. Nov. 2026, 07:05". */
export function dateTimeLabel(instant: string | Date): string {
	return new Intl.DateTimeFormat(appLocale(), {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(typeof instant === 'string' ? new Date(instant) : instant);
}

/** A moment's day only, from an ISO timestamp: "30 Nov 2026". */
export function instantDateLabel(instant: string | Date): string {
	return new Intl.DateTimeFormat(appLocale(), {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	}).format(typeof instant === 'string' ? new Date(instant) : instant);
}

const utcFormat = (iso: string, options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(appLocale(), { ...options, timeZone: 'UTC' }).format(parseIso(iso));

/** "Di" / "Tue". */
export const shortWeekday = (iso: string): string =>
	utcFormat(iso, { weekday: 'short' }).replace('.', '');

const dayMonth = (iso: string): string => utcFormat(iso, { day: 'numeric', month: 'short' });

/** "Mo 28. Dez." / "Mon 28 Dec". */
export const planDayLabel = (iso: string): string => `${shortWeekday(iso)} ${dayMonth(iso)}`;

/** "Mo 28" / "Mon 28". */
export const weekdayDayLabel = (iso: string): string =>
	`${shortWeekday(iso)} ${utcFormat(iso, { day: 'numeric' })}`;

export const rangeText = (from: string, to: string) => ({
	from: dayMonth(from),
	to: dayMonth(to)
});
