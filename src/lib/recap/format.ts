import { getLocale } from '$lib/paraglide/runtime';
import * as m from '$lib/paraglide/messages';
import { appLocale } from '$lib/utils/ledger-dates';
import type { DayIndex, RecapTypeKey } from './types';

const DAY_MS = 86_400_000;

export function bigNumber(value: number, digits = 0): string {
	const formatted = new Intl.NumberFormat('en', {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	}).format(value);
	if (getLocale() !== 'de') return formatted;
	return formatted.replace(/[,.]/g, (mark) => (mark === ',' ? '’' : ','));
}

const utcDay = (year: number, day: DayIndex) => new Date(Date.UTC(year, 0, 1) + day * DAY_MS);

const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(appLocale(), { ...options, timeZone: 'UTC' }).format(date);

export const recapDate = (year: number, day: DayIndex): string =>
	format(utcDay(year, day), { day: 'numeric', month: 'long' });

export const monthOf = (year: number, day: DayIndex): number => utcDay(year, day).getUTCMonth();

export const monthName = (month: number): string =>
	format(new Date(Date.UTC(2026, month, 1)), { month: 'long' });

export const monthInitial = (month: number): string => monthName(month).slice(0, 1);

export const clockTime = (minute: number): string =>
	`${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

export const hoursMinutes = (minutes: number): string =>
	`${Math.floor(minutes / 60)}\u00a0h\u00a0${Math.round(minutes % 60)}\u00a0min`;

export const typeName = (key: RecapTypeKey): string =>
	({
		clockwork: m.recap_type_clockwork,
		explorer: m.recap_type_explorer,
		loyalist: m.recap_type_loyalist,
		cook: m.recap_type_cook,
		weekender: m.recap_type_weekender
	})[key]();

export function shortName(name: string, max: number): string {
	const letters = [...name];
	if (letters.length <= max) return name;
	const cut = letters.slice(0, max - 1).join('');
	const word = letters[max - 1] === ' ' ? -1 : cut.lastIndexOf(' ');
	return `${cut.slice(0, word > max / 2 ? word : undefined).replace(/[\s,;:–-]+$/, '')}…`;
}
