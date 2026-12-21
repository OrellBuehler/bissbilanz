import { describe, test, expect } from 'vitest';
import {
	isSupplementDue,
	isSupplementDueOnDay,
	formatSchedule,
	parseDosage
} from '$lib/utils/supplements';

describe('isSupplementDue', () => {
	test('daily is always due', () => {
		expect(isSupplementDue('daily', null, null, new Date('2026-02-17'))).toBe(true);
		expect(isSupplementDue('daily', null, null, new Date('2026-02-18'))).toBe(true);
	});

	test('every_other_day: due on even days from start', () => {
		const start = '2026-02-01';
		// Feb 1 = day 0 (even) -> due
		expect(isSupplementDue('every_other_day', null, start, new Date('2026-02-01'))).toBe(true);
		// Feb 2 = day 1 (odd) -> not due
		expect(isSupplementDue('every_other_day', null, start, new Date('2026-02-02'))).toBe(false);
		// Feb 3 = day 2 (even) -> due
		expect(isSupplementDue('every_other_day', null, start, new Date('2026-02-03'))).toBe(true);
	});

	test('every_other_day: defaults to due when no start date', () => {
		expect(isSupplementDue('every_other_day', null, null, new Date('2026-02-17'))).toBe(true);
	});

	test('weekly: due on matching day of week', () => {
		// 2026-02-17 is a Tuesday (day 2)
		expect(isSupplementDue('weekly', [2], null, new Date('2026-02-17'))).toBe(true);
		expect(isSupplementDue('weekly', [1], null, new Date('2026-02-17'))).toBe(false);
	});

	test('specific_days: due on matching days', () => {
		// Mon=1, Wed=3, Fri=5
		// 2026-02-17 is Tuesday (day 2) - not in list
		expect(isSupplementDue('specific_days', [1, 3, 5], null, new Date('2026-02-17'))).toBe(false);
		// 2026-02-18 is Wednesday (day 3) - in list
		expect(isSupplementDue('specific_days', [1, 3, 5], null, new Date('2026-02-18'))).toBe(true);
	});

	test('specific_days: not due when no days set', () => {
		expect(isSupplementDue('specific_days', [], null, new Date('2026-02-17'))).toBe(false);
		expect(isSupplementDue('specific_days', null, null, new Date('2026-02-17'))).toBe(false);
	});
});

describe('parseDosage', () => {
	test('parses simple "<number> <unit>" strings', () => {
		expect(parseDosage('1000 IU')).toEqual({ dosage: 1000, unit: 'IU', parsed: true });
		expect(parseDosage('0.5 mg')).toEqual({ dosage: 0.5, unit: 'mg', parsed: true });
		expect(parseDosage('  200 mcg  ')).toEqual({ dosage: 200, unit: 'mcg', parsed: true });
	});

	test('refuses free-form text so callers can preserve it verbatim', () => {
		// Richer labels (e.g. branded supplements with an ingredient list
		// baked into the dosage string) must NOT parse — the form relies on
		// `parsed: false` to keep originalText around for round-trip safety.
		expect(parseDosage('5000 IU, sunflower oil').parsed).toBe(false);
		expect(parseDosage('mg').parsed).toBe(false);
		expect(parseDosage('1 g extract')).toMatchObject({ parsed: false });
	});

	test('treats empty / null / non-numeric input as unparsed', () => {
		expect(parseDosage(null)).toEqual({ dosage: 0, unit: 'mg', parsed: false });
		expect(parseDosage(undefined)).toEqual({ dosage: 0, unit: 'mg', parsed: false });
		expect(parseDosage('')).toEqual({ dosage: 0, unit: 'mg', parsed: false });
		expect(parseDosage('abc mg')).toEqual({ dosage: 0, unit: 'mg', parsed: false });
	});

	test('rebuilt "<dosage> <unit>" round-trips through parseDosage', () => {
		const original = { dosage: 42, unit: 'mg' };
		const rebuilt = `${original.dosage} ${original.unit}`;
		const parsed = parseDosage(rebuilt);
		expect(parsed.parsed).toBe(true);
		expect(parsed.dosage).toBe(original.dosage);
		expect(parsed.unit).toBe(original.unit);
	});
});

describe('formatSchedule', () => {
	test('daily', () => {
		expect(formatSchedule('daily', null)).toBe('Daily');
	});

	test('every_other_day', () => {
		expect(formatSchedule('every_other_day', null)).toBe('Every other day');
	});

	test('specific_days', () => {
		expect(formatSchedule('specific_days', [1, 3, 5])).toBe('Mon, Wed, Fri');
	});

	test('weekly with no days', () => {
		expect(formatSchedule('weekly', [])).toBe('No days set');
	});
});

describe('isSupplementDueOnDay', () => {
	const weekly = { scheduleType: 'weekly', scheduleDays: [0], scheduleStartDate: '2026-12-10' };

	test('a Sunday-only supplement is due on Sunday and not on Thursday', () => {
		expect(isSupplementDueOnDay(weekly, '2026-12-13')).toBe(true);
		expect(isSupplementDueOnDay(weekly, '2026-12-11')).toBe(false);
	});

	test('reads the day as a local calendar day', () => {
		const twiceAWeek = {
			scheduleType: 'specific_days',
			scheduleDays: [1, 4],
			scheduleStartDate: null
		};
		expect(isSupplementDueOnDay(twiceAWeek, '2026-12-14')).toBe(true);
		expect(isSupplementDueOnDay(twiceAWeek, '2026-12-17')).toBe(true);
		expect(isSupplementDueOnDay(twiceAWeek, '2026-12-15')).toBe(false);
	});

	test('every other day counts from the start date', () => {
		const alternate = {
			scheduleType: 'every_other_day',
			scheduleDays: null,
			scheduleStartDate: '2026-12-10'
		};
		expect(isSupplementDueOnDay(alternate, '2026-12-12')).toBe(true);
		expect(isSupplementDueOnDay(alternate, '2026-12-11')).toBe(false);
	});

	test('daily is due every day', () => {
		const daily = { scheduleType: 'daily', scheduleDays: null, scheduleStartDate: null };
		expect(isSupplementDueOnDay(daily, '2026-12-11')).toBe(true);
	});

	describe('with a recurrence rule', () => {
		const everyOtherWeek = {
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4],
			scheduleStartDate: '2026-12-07'
		};

		test('every other week counts its weeks from the start date', () => {
			expect(isSupplementDueOnDay(everyOtherWeek, '2026-12-07')).toBe(true);
			expect(isSupplementDueOnDay(everyOtherWeek, '2026-12-10')).toBe(true);
			expect(isSupplementDueOnDay(everyOtherWeek, '2026-12-14')).toBe(false);
			expect(isSupplementDueOnDay(everyOtherWeek, '2026-12-17')).toBe(false);
			expect(isSupplementDueOnDay(everyOtherWeek, '2026-12-21')).toBe(true);
		});

		test('the rule wins over the legacy fields', () => {
			const monthly = {
				scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=-1',
				scheduleType: 'daily',
				scheduleDays: null,
				scheduleStartDate: null
			};
			expect(isSupplementDueOnDay(monthly, '2026-12-31')).toBe(true);
			expect(isSupplementDueOnDay(monthly, '2026-12-30')).toBe(false);
		});

		test('an unreadable rule falls back to the legacy fields', () => {
			const broken = {
				scheduleRule: 'FREQ=YEARLY',
				scheduleType: 'specific_days',
				scheduleDays: [1],
				scheduleStartDate: null
			};
			expect(isSupplementDueOnDay(broken, '2026-12-14')).toBe(true);
			expect(isSupplementDueOnDay(broken, '2026-12-15')).toBe(false);
		});
	});
});
