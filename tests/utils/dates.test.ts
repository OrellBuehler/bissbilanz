import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	formatTime24h,
	getMonthDays,
	shiftDate,
	today,
	todayInTimeZone
} from '../../src/lib/utils/dates';

describe('shiftDate', () => {
	test('shifts date by days', () => {
		expect(shiftDate('2026-02-03', -1)).toBe('2026-02-02');
	});

	test('handles month boundaries', () => {
		expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28');
	});

	test('shifts forward', () => {
		expect(shiftDate('2026-02-03', 1)).toBe('2026-02-04');
	});
});

describe('todayInTimeZone', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	test('buckets by the local day in the given timezone', () => {
		// 2026-06-20 23:30 UTC: already the 21st in Zurich (UTC+2 summer),
		// still the 20th in New York (UTC-4) and UTC.
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-06-20T23:30:00Z'));
		expect(todayInTimeZone('Europe/Zurich')).toBe('2026-06-21');
		expect(todayInTimeZone('America/New_York')).toBe('2026-06-20');
		expect(todayInTimeZone('UTC')).toBe('2026-06-20');
	});

	test('rolls back across midnight for timezones behind UTC', () => {
		// 2026-06-20 02:00 UTC: still the 19th in Los Angeles (UTC-7).
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-06-20T02:00:00Z'));
		expect(todayInTimeZone('UTC')).toBe('2026-06-20');
		expect(todayInTimeZone('America/Los_Angeles')).toBe('2026-06-19');
	});

	test('today() equals the runtime-local timezone bucket', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-06-20T12:00:00Z'));
		const runtimeTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		expect(today()).toBe(todayInTimeZone(runtimeTz));
	});
});

describe('getMonthDays', () => {
	const originalTz = process.env.TZ;

	afterEach(() => {
		process.env.TZ = originalTz;
	});

	test('lists every day of the month in a zone east of UTC', () => {
		// Local midnight in Zurich is still the previous day in UTC: building the
		// dates from local midnights shifted every day back by one.
		process.env.TZ = 'Europe/Zurich';
		expect(new Date(2026, 2, 1).getTimezoneOffset()).toBe(-60);
		const { days, firstDay, lastDay } = getMonthDays(2026, 2);
		expect(days).toHaveLength(31);
		expect(days[0]).toBe('2026-03-01');
		expect(days[30]).toBe('2026-03-31');
		expect(firstDay.getUTCDate()).toBe(1);
		expect(lastDay.getUTCDate()).toBe(31);
	});

	test('handles February in a leap year west of UTC', () => {
		process.env.TZ = 'America/New_York';
		const { days } = getMonthDays(2028, 1);
		expect(days).toHaveLength(29);
		expect(days.at(-1)).toBe('2028-02-29');
	});
});

describe('formatTime24h', () => {
	test('is zero-padded 24-hour local time', () => {
		expect(formatTime24h(new Date(2026, 2, 15, 7, 5).toISOString())).toBe('07:05');
		expect(formatTime24h(new Date(2026, 2, 15, 0, 30).toISOString())).toBe('00:30');
		expect(formatTime24h(null)).toBe('');
	});
});
