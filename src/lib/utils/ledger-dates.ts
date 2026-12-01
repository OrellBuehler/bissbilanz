import { getLocale } from '$lib/paraglide/runtime';

/**
 * Dates as the Ledger headers set them, in the app language (not the browser
 * region): "Monday, 30 Nov" / "Montag, 30. Nov.", the year only outside the
 * current year. Same rule as the mobile apps' header eyebrows.
 */
const intlLocale = (): string => (getLocale() === 'de' ? 'de-DE' : 'en-GB');

const parseIso = (iso: string): Date => {
	const [year, month, day] = iso.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day));
};

export function headerDayLabel(iso: string, now: Date = new Date()): string {
	const date = parseIso(iso);
	const sameYear = date.getUTCFullYear() === now.getFullYear();
	const weekday = new Intl.DateTimeFormat(intlLocale(), {
		weekday: 'long',
		timeZone: 'UTC'
	}).format(date);
	const day = new Intl.DateTimeFormat(intlLocale(), {
		day: 'numeric',
		month: 'short',
		...(sameYear ? {} : { year: 'numeric' }),
		timeZone: 'UTC'
	}).format(date);
	return `${weekday}, ${day}`;
}

/** "24 – 30 Nov", "2 Nov – 1 Dec" for an inclusive ISO range. */
export function rangeLabel(startIso: string, endIso: string): string {
	const formatter = new Intl.DateTimeFormat(intlLocale(), {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	return formatter.formatRange(parseIso(startIso), parseIso(endIso));
}

/** A short day label for rows: "Mon 30 Nov" / "Mo., 30. Nov.". */
export function shortDayLabel(iso: string): string {
	return new Intl.DateTimeFormat(intlLocale(), {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(parseIso(iso));
}

/** "15 Mar" / "15. März": a day as a screen title when it is not today. */
export function shortDate(iso: string): string {
	return new Intl.DateTimeFormat(intlLocale(), {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(parseIso(iso));
}
