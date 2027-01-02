import * as m from '$lib/paraglide/messages';

export const shiftDate = (isoDate: string, days: number) => {
	const date = new Date(isoDate + 'T00:00:00Z');
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
};

/**
 * The calendar date (YYYY-MM-DD) for "now" in the given IANA timezone.
 * Server callers pass the user's stored timezone so days bucket in the user's
 * local day rather than UTC.
 */
export const todayInTimeZone = (timeZone: string): string => {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(new Date());
	const get = (type: string) => parts.find((p) => p.type === type)!.value;
	return `${get('year')}-${get('month')}-${get('day')}`;
};

/** The local calendar day of an instant. */
export const isoDateOf = (d: Date): string =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const isoTime = (at: number): string => new Date(at).toISOString();

/**
 * The current calendar date in the runtime-local timezone. In the browser this
 * is the user's device timezone (the correct "today" for display + logging).
 * Server code must use {@link todayInTimeZone} with the user's stored timezone
 * instead, since the server's runtime timezone is not the user's.
 */
export const today = () => isoDateOf(new Date());

export const yesterday = () => shiftDate(today(), -1);

export const tomorrow = () => shiftDate(today(), 1);

export const isValidIsoDate = (s: string): boolean => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
	const d = new Date(s + 'T00:00:00Z');
	return d.toISOString().startsWith(s);
};

/**
 * The ISO dates of a month (`month` 0-11), built on UTC calendar dates so no
 * day shifts in a time zone east of UTC (local midnight there is the previous
 * day in UTC). `firstDay`/`lastDay` are UTC midnights: read them with getUTC*.
 */
export const getMonthDays = (year: number, month: number) => {
	const firstDay = new Date(Date.UTC(year, month, 1));
	const lastDay = new Date(Date.UTC(year, month + 1, 0));
	const days: string[] = [];
	for (let d = 1; d <= lastDay.getUTCDate(); d++) {
		days.push(new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10));
	}
	return { firstDay, lastDay, days };
};

export const getMonthName = (month: number) =>
	[
		m.month_january,
		m.month_february,
		m.month_march,
		m.month_april,
		m.month_may,
		m.month_june,
		m.month_july,
		m.month_august,
		m.month_september,
		m.month_october,
		m.month_november,
		m.month_december
	][month]();

export const daysBetween = (startDate: string, endDate: string): number => {
	const start = new Date(startDate + 'T00:00:00Z');
	const end = new Date(endDate + 'T00:00:00Z');
	return Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
};

export const getDayOfWeek = (isoDate: string) => new Date(isoDate + 'T00:00:00Z').getUTCDay();

export const daysAgo = (days: number) => shiftDate(today(), -(days - 1));

export const currentTime24h = (): string => {
	const now = new Date();
	return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

/**
 * Convert an HH:MM time string to an ISO 8601 datetime for the given date.
 * Returns null if the time string is empty/falsy.
 */
export const timeToIsoString = (time: string, isoDate: string): string | null => {
	if (!time) return null;
	const [h, min] = time.split(':').map(Number);
	const [y, mo, d] = isoDate.split('-').map(Number);
	return new Date(y, mo - 1, d, h, min).toISOString();
};

/**
 * HH:MM on the device's clock, always 24-hour (a time input's value). For a
 * time shown to the user use `timeLabel` from `$lib/utils/ledger-dates`.
 */
export const formatTime24h = (iso: string | null | undefined): string => {
	if (!iso) return '';
	const d = new Date(iso);
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
