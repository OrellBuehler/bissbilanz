import { afterEach, describe, expect, test, vi } from 'vitest';

let locale = 'en';
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getLocale: () => locale
}));

const {
	appLocale,
	dateTimeLabel,
	dayLabel,
	headerDayLabel,
	instantDateLabel,
	rangeLabel,
	shortDate,
	shortDayLabel,
	timeLabel
} = await import('../../src/lib/utils/ledger-dates');

const { shiftDate, today } = await import('../../src/lib/utils/dates');

const NOW = new Date('2026-11-30T12:00:00Z');

describe('Ledger date labels', () => {
	afterEach(() => {
		locale = 'en';
	});

	test('a header day spells out the weekday, day and short month', () => {
		expect(headerDayLabel('2026-11-30', NOW)).toBe('Monday, 30 Nov');
		locale = 'de';
		expect(headerDayLabel('2026-11-30', NOW)).toBe('Montag, 30. Nov.');
	});

	test('a header day outside the current year adds the year', () => {
		expect(headerDayLabel('2025-03-15', NOW)).toBe('Saturday, 15 Mar 2025');
	});

	test('a range collapses a shared month', () => {
		// ICU puts thin spaces around the dash.
		expect(rangeLabel('2026-11-24', '2026-11-30')).toMatch(/^24\s*–\s*30 Nov$/);
		expect(rangeLabel('2026-11-02', '2026-12-01')).toMatch(/^2 Nov\s*–\s*1 Dec$/);
	});

	test('short dates for titles and rows follow the app language', () => {
		expect(shortDate('2026-03-15')).toBe('15 March');
		expect(shortDayLabel('2026-03-15')).toBe('Sun 15 Mar');
		locale = 'de';
		expect(shortDate('2026-03-15')).toBe('15. März');
	});

	test('a row day says Today, Yesterday or Tomorrow around today', () => {
		const now = today();
		expect(dayLabel(now)).toBe('Today');
		expect(dayLabel(shiftDate(now, -1))).toBe('Yesterday');
		expect(dayLabel(shiftDate(now, 1))).toBe('Tomorrow');
		expect(dayLabel('2026-03-15')).toBe('Sun 15 Mar');
		locale = 'de';
		expect(appLocale()).toBe('de-DE');
		expect(dayLabel('2026-03-15')).toBe('So., 15. März');
	});

	test('times are 24-hour in both languages, whatever the browser region', () => {
		const morning = new Date(2026, 2, 15, 7, 5);
		const evening = new Date(2026, 2, 15, 19, 40);
		expect(timeLabel(morning)).toBe('07:05');
		expect(timeLabel(evening.toISOString())).toBe('19:40');
		expect(dateTimeLabel(evening)).toMatch(/^15 Mar 2026,? 19:40$/);
		expect(instantDateLabel(evening.toISOString())).toBe('15 Mar 2026');
		locale = 'de';
		expect(timeLabel(evening)).toBe('19:40');
		expect(instantDateLabel(evening)).toBe('15. März 2026');
	});
});
