import { describe, expect, test } from 'vitest';
import {
	initialScheduleState,
	nextScheduleDue,
	ruleFromScheduleState,
	scheduleStateValid,
	schedulePayload,
	setScheduleFrequency,
	setScheduleInterval,
	skipsShortMonths,
	toggleScheduleMonthDay,
	toggleScheduleWeekday,
	usesStartDate,
	type ScheduleEditorState
} from '$lib/components/supplements/schedule-editor';

const TODAY = '2026-12-21';

const state = (patch: Partial<ScheduleEditorState> = {}): ScheduleEditorState => ({
	freq: 'daily',
	interval: 1,
	weekdays: [1],
	monthDays: [21],
	startDate: TODAY,
	...patch
});

describe('initialScheduleState', () => {
	test('a new supplement repeats every day, with today as the day to pick', () => {
		expect(initialScheduleState(null, TODAY)).toEqual({
			freq: 'daily',
			interval: 1,
			weekdays: [1],
			monthDays: [21],
			startDate: TODAY
		});
	});

	test('reads the resolved rule of a stored supplement', () => {
		expect(
			initialScheduleState(
				{
					scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,MO',
					scheduleType: 'daily',
					scheduleDays: null,
					scheduleStartDate: '2026-12-07'
				},
				TODAY
			)
		).toEqual({
			freq: 'weekly',
			interval: 2,
			weekdays: [1, 4],
			monthDays: [21],
			startDate: '2026-12-07'
		});
	});

	test('reads a legacy schedule through its rule', () => {
		expect(
			initialScheduleState(
				{ scheduleType: 'specific_days', scheduleDays: [0, 3], scheduleStartDate: null },
				TODAY
			)
		).toMatchObject({ freq: 'weekly', interval: 1, weekdays: [3, 0], startDate: TODAY });
		expect(
			initialScheduleState({ scheduleType: 'every_other_day', scheduleDays: null }, TODAY)
		).toMatchObject({ freq: 'daily', interval: 2 });
	});

	test('keeps a stored monthly rule with its last day', () => {
		expect(
			initialScheduleState(
				{ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1,-1', scheduleType: 'daily', scheduleDays: null },
				TODAY
			)
		).toMatchObject({ freq: 'monthly', monthDays: [1, -1], weekdays: [1] });
	});
});

describe('changing the repetition', () => {
	test('the unit clamps the interval to its bound', () => {
		const daily = setScheduleInterval(state(), 300);
		expect(daily.interval).toBe(300);
		expect(setScheduleFrequency(daily, 'weekly').interval).toBe(52);
		expect(setScheduleFrequency(daily, 'monthly').interval).toBe(12);
		expect(setScheduleFrequency(setScheduleFrequency(daily, 'monthly'), 'daily').interval).toBe(12);
	});

	test('the interval stays a whole number from 1 to the unit bound', () => {
		expect(setScheduleInterval(state(), 0).interval).toBe(1);
		expect(setScheduleInterval(state(), -4).interval).toBe(1);
		expect(setScheduleInterval(state(), 2.6).interval).toBe(3);
		expect(setScheduleInterval(state(), Number.NaN).interval).toBe(1);
		expect(setScheduleInterval(state(), 500).interval).toBe(365);
		expect(setScheduleInterval(state({ freq: 'weekly' }), 500).interval).toBe(52);
		expect(setScheduleInterval(state({ freq: 'monthly' }), 500).interval).toBe(12);
	});

	test('weekdays and month days toggle on and off', () => {
		const picked = toggleScheduleWeekday(state({ weekdays: [1] }), 4);
		expect(picked.weekdays).toEqual([1, 4]);
		expect(toggleScheduleWeekday(picked, 1).weekdays).toEqual([4]);
		const days = toggleScheduleMonthDay(state({ monthDays: [1] }), -1);
		expect(days.monthDays).toEqual([1, -1]);
		expect(toggleScheduleMonthDay(days, 1).monthDays).toEqual([-1]);
	});
});

describe('ruleFromScheduleState', () => {
	test('daily needs no day', () => {
		expect(ruleFromScheduleState(state({ interval: 3 }))).toEqual({
			freq: 'daily',
			interval: 3,
			weekdays: [],
			monthDays: []
		});
	});

	test('weekly and monthly carry only their own days', () => {
		expect(ruleFromScheduleState(state({ freq: 'weekly', weekdays: [4, 1] }))).toEqual({
			freq: 'weekly',
			interval: 1,
			weekdays: [4, 1],
			monthDays: []
		});
		expect(ruleFromScheduleState(state({ freq: 'monthly', monthDays: [15, -1] }))).toEqual({
			freq: 'monthly',
			interval: 1,
			weekdays: [],
			monthDays: [15, -1]
		});
	});

	test('weekly and monthly without a day have no rule', () => {
		expect(ruleFromScheduleState(state({ freq: 'weekly', weekdays: [] }))).toBeNull();
		expect(ruleFromScheduleState(state({ freq: 'monthly', monthDays: [] }))).toBeNull();
	});
});

describe('hints', () => {
	test('days from the 29th on skip the months that lack them', () => {
		expect(skipsShortMonths(state({ freq: 'monthly', monthDays: [28] }))).toBe(false);
		expect(skipsShortMonths(state({ freq: 'monthly', monthDays: [1, 29] }))).toBe(true);
		expect(skipsShortMonths(state({ freq: 'monthly', monthDays: [31] }))).toBe(true);
		expect(skipsShortMonths(state({ freq: 'monthly', monthDays: [-1] }))).toBe(false);
		expect(skipsShortMonths(state({ freq: 'weekly', monthDays: [31] }))).toBe(false);
	});

	test('the start date matters only for a cycle longer than one unit', () => {
		expect(usesStartDate(state())).toBe(false);
		expect(usesStartDate(state({ interval: 2 }))).toBe(true);
		expect(usesStartDate(state({ freq: 'weekly', interval: 1 }))).toBe(false);
		expect(usesStartDate(state({ freq: 'monthly', interval: 3 }))).toBe(true);
	});
});

describe('scheduleStateValid and schedulePayload', () => {
	test('a complete rule is valid and sends the rule with its legacy fields', () => {
		expect(scheduleStateValid(state())).toBe(true);
		expect(schedulePayload(state())).toEqual({
			scheduleRule: 'FREQ=DAILY',
			scheduleType: 'daily'
		});
		expect(schedulePayload(state({ interval: 2 }))).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleStartDate: TODAY
		});
	});

	test('a weekly rule sends its weekdays as the legacy days, Monday first in the rule', () => {
		expect(schedulePayload(state({ freq: 'weekly', weekdays: [4, 0, 1] }))).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,TH,SU',
			scheduleType: 'specific_days',
			scheduleDays: [0, 1, 4]
		});
	});

	test('an every other week rule keeps its start date', () => {
		expect(
			schedulePayload(
				state({ freq: 'weekly', interval: 2, weekdays: [1, 4], startDate: '2026-12-07' })
			)
		).toMatchObject({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleStartDate: '2026-12-07'
		});
	});

	test('a monthly rule keeps its days in the rule only', () => {
		const payload = schedulePayload(state({ freq: 'monthly', monthDays: [-1, 15] }));
		expect(payload?.scheduleRule).toBe('FREQ=MONTHLY;BYMONTHDAY=15,-1');
		expect(payload?.scheduleType).toBeDefined();
	});

	test('an incomplete rule or a bad start date cannot be saved', () => {
		expect(scheduleStateValid(state({ freq: 'weekly', weekdays: [] }))).toBe(false);
		expect(schedulePayload(state({ freq: 'monthly', monthDays: [] }))).toBeNull();
		expect(scheduleStateValid(state({ interval: 2, startDate: '2026-02-30' }))).toBe(false);
		expect(schedulePayload(state({ interval: 2, startDate: '' }))).toBeNull();
		expect(scheduleStateValid(state({ interval: 1, startDate: '' }))).toBe(true);
	});
});

describe('nextScheduleDue', () => {
	test('names the first day on or after the given one', () => {
		expect(nextScheduleDue(state(), TODAY)).toBe(TODAY);
		expect(nextScheduleDue(state({ freq: 'weekly', weekdays: [4] }), TODAY)).toBe('2026-12-24');
		expect(
			nextScheduleDue(
				state({ freq: 'weekly', interval: 2, weekdays: [1], startDate: '2026-12-21' }),
				'2026-12-22'
			)
		).toBe('2027-01-04');
		expect(nextScheduleDue(state({ freq: 'monthly', monthDays: [-1] }), TODAY)).toBe('2026-12-31');
	});

	test('has no next day for an incomplete rule', () => {
		expect(nextScheduleDue(state({ freq: 'weekly', weekdays: [] }), TODAY)).toBeNull();
	});
});
