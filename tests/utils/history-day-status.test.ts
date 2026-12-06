import { describe, expect, test } from 'vitest';
import { calendarDayStatuses, dayStatusFor } from '$lib/components/history/day-status';

describe('history calendar day status', () => {
	test('within 10 % of the goal is on target, above is over, below is logged', () => {
		expect(dayStatusFor(2100, 2000)).toBe('on-target');
		expect(dayStatusFor(2300, 2000)).toBe('over');
		expect(dayStatusFor(1500, 2000)).toBe('logged');
		expect(dayStatusFor(1500, null)).toBe('logged');
	});

	test('each logged day is judged against its own activity-raised goal', () => {
		const days = {
			'2026-12-01': { calories: 2300, hasEntries: true, activityCalories: 600 },
			'2026-12-02': { calories: 2300, hasEntries: true },
			'2026-12-03': { calories: 0, hasEntries: false, activityCalories: 600 }
		};

		// 2000 + 600 × 50 % = 2300 on the first day; the second keeps 2000.
		expect(calendarDayStatuses(days, 2000, { enabled: true, creditPercent: 50 })).toEqual({
			'2026-12-01': 'on-target',
			'2026-12-02': 'over'
		});
		expect(calendarDayStatuses(days, 2000, { enabled: false, creditPercent: 50 })).toEqual({
			'2026-12-01': 'over',
			'2026-12-02': 'over'
		});
	});
});
