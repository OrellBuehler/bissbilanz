import { afterEach, describe, expect, test, vi } from 'vitest';

let locale = 'en';
vi.mock('$lib/paraglide/runtime', () => ({ getLocale: () => locale }));

const { headerDayLabel, rangeLabel, shortDate, shortDayLabel } =
	await import('../../src/lib/utils/ledger-dates');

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
});
