import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolveSleepTimes } from '$lib/utils/sleep-times';

const originalZone = process.env.TZ;

beforeAll(() => {
	process.env.TZ = 'Europe/Zurich';
});

afterAll(() => {
	if (originalZone === undefined) delete process.env.TZ;
	else process.env.TZ = originalZone;
});

const resolve = (bedtime: string, wakeTime: string, durationMinutes = 480, date = '2026-10-20') =>
	resolveSleepTimes(date, bedtime, wakeTime, durationMinutes);

describe('resolveSleepTimes', () => {
	test('puts an evening bedtime on the day before the morning it ends', () => {
		expect(resolve('23:00', '07:00')).toEqual({
			bedtime: '2026-10-19T21:00:00.000Z',
			wakeTime: '2026-10-20T05:00:00.000Z'
		});
	});

	test('keeps a bedtime after midnight on the wake date', () => {
		expect(resolve('00:30', '07:00', 390)).toEqual({
			bedtime: '2026-10-19T22:30:00.000Z',
			wakeTime: '2026-10-20T05:00:00.000Z'
		});
	});

	test('keeps a nap on its day', () => {
		expect(resolve('13:00', '14:30', 90)).toEqual({
			bedtime: '2026-10-20T11:00:00.000Z',
			wakeTime: '2026-10-20T12:30:00.000Z'
		});
	});

	test('treats equal times as a full day', () => {
		expect(resolve('07:00', '07:00', 1440).bedtime).toBe('2026-10-19T05:00:00.000Z');
	});

	test('dates a bedtime without a wake time by the sleep duration', () => {
		expect(resolve('23:00', '', 450)).toEqual({
			bedtime: '2026-10-19T21:00:00.000Z',
			wakeTime: null
		});
		expect(resolve('00:30', '', 390).bedtime).toBe('2026-10-19T22:30:00.000Z');
		expect(resolve('13:00', '', 90).bedtime).toBe('2026-10-20T11:00:00.000Z');
	});

	test('keeps a wake time without a bedtime on the entry date', () => {
		expect(resolve('', '07:00')).toEqual({
			bedtime: null,
			wakeTime: '2026-10-20T05:00:00.000Z'
		});
		expect(resolve('', '')).toEqual({ bedtime: null, wakeTime: null });
	});

	test('follows the clock change, month ends and leap days', () => {
		expect(resolve('23:00', '07:00', 540, '2026-10-25')).toEqual({
			bedtime: '2026-10-24T21:00:00.000Z',
			wakeTime: '2026-10-25T06:00:00.000Z'
		});
		expect(resolve('23:00', '07:00', 480, '2027-01-01').bedtime).toBe('2026-12-31T22:00:00.000Z');
		expect(resolve('23:00', '07:00', 480, '2028-03-01').bedtime).toBe('2028-02-29T22:00:00.000Z');
	});
});
