import { describe, expect, test } from 'vitest';
import { heatmapDay, heatmapStatus } from '../../src/lib/utils/insights';

describe('heatmapStatus', () => {
	test('returns "none" when no entries', () => {
		expect(heatmapStatus(0, false, 2000)).toBe('none');
	});

	test('returns "no-goal" when hasEntries but calorieGoal is 0', () => {
		expect(heatmapStatus(1500, true, 0)).toBe('no-goal');
	});

	test('returns "on-target" when within ±10% of goal', () => {
		expect(heatmapStatus(2000, true, 2000)).toBe('on-target');
		expect(heatmapStatus(1800, true, 2000)).toBe('on-target');
		expect(heatmapStatus(2200, true, 2000)).toBe('on-target');
	});

	test('exactly at 90% boundary is on-target', () => {
		expect(heatmapStatus(1800, true, 2000)).toBe('on-target');
	});

	test('exactly at 110% boundary is on-target', () => {
		expect(heatmapStatus(2200, true, 2000)).toBe('on-target');
	});

	test('returns "over" when ratio > 1.1 and <= 1.3', () => {
		expect(heatmapStatus(2400, true, 2000)).toBe('over');
	});

	test('returns "over-high" when ratio > 1.3', () => {
		expect(heatmapStatus(2700, true, 2000)).toBe('over-high');
	});

	test('returns "under" when ratio < 0.9 and >= 0.7', () => {
		expect(heatmapStatus(1500, true, 2000)).toBe('under');
	});

	test('returns "under-high" when ratio < 0.7', () => {
		expect(heatmapStatus(1300, true, 2000)).toBe('under-high');
	});

	test('zero calories with entries returns "under-high"', () => {
		expect(heatmapStatus(0, true, 2000)).toBe('under-high');
	});

	test('boundary at 70% is "under"', () => {
		expect(heatmapStatus(1400, true, 2000)).toBe('under');
	});

	test('just below 70% is "under-high"', () => {
		expect(heatmapStatus(1399, true, 2000)).toBe('under-high');
	});

	test('boundary at 130% is "over"', () => {
		expect(heatmapStatus(2600, true, 2000)).toBe('over');
	});

	test('just above 130% is "over-high"', () => {
		expect(heatmapStatus(2601, true, 2000)).toBe('over-high');
	});
});

describe('heatmapDay', () => {
	const on = { enabled: true, creditPercent: 50 };
	const off = { enabled: false, creditPercent: 50 };

	test('judges a day against its activity-raised goal', () => {
		// 2250 is over a 2000 goal by 12.5 %, on target against 2000 + 600 × 50 %.
		const day = { calories: 2250, hasEntries: true, activityCalories: 600 };
		expect(heatmapDay(day, 2000, on)).toEqual({ status: 'on-target', bonus: 300 });
		expect(heatmapDay(day, 2000, off)).toEqual({ status: 'over', bonus: 0 });
	});

	test('the bonus is whole kcal, also on a fractional goal', () => {
		const day = { calories: 2000, hasEntries: true, activityCalories: 400 };
		expect(heatmapDay(day, 2000.1, { enabled: true, creditPercent: 50 }).bonus).toBe(200);
		expect(heatmapDay(day, 1999.7, { enabled: true, creditPercent: 33 }).bonus).toBe(132);
	});

	test('a day without activity, a missing day and no goal', () => {
		expect(heatmapDay({ calories: 1500, hasEntries: true }, 2000, on)).toEqual({
			status: 'under',
			bonus: 0
		});
		expect(heatmapDay(undefined, 2000, on)).toEqual({ status: 'none', bonus: 0 });
		expect(heatmapDay({ calories: 1500, hasEntries: true, activityCalories: 400 }, 0, on)).toEqual({
			status: 'no-goal',
			bonus: 0
		});
	});
});
