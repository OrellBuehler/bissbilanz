import { afterEach, describe, expect, test, vi } from 'vitest';
import { scheduleLabel, scheduleRuleLabel } from '$lib/components/supplements/schedule-label';
import { parseScheduleRule } from '$lib/utils/supplement-schedule';

const app = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getLocale: () => app.locale
}));

afterEach(() => {
	app.locale = 'en';
});

const label = (rule: string) => scheduleRuleLabel(parseScheduleRule(rule));

const WORDINGS: [string, string, string][] = [
	['FREQ=DAILY', 'Daily', 'Täglich'],
	['FREQ=DAILY;INTERVAL=2', 'Every other day', 'Jeden zweiten Tag'],
	['FREQ=DAILY;INTERVAL=3', 'Every 3 days', 'Alle 3 Tage'],
	['FREQ=WEEKLY;BYDAY=TH,MO', 'Mon, Thu', 'Mo, Do'],
	['FREQ=WEEKLY;BYDAY=SU,MO', 'Mon, Sun', 'Mo, So'],
	['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', 'Every other week: Mon, Thu', 'Jede zweite Woche: Mo, Do'],
	['FREQ=WEEKLY;INTERVAL=3;BYDAY=FR', 'Every 3 weeks: Fri', 'Alle 3 Wochen: Fr'],
	['FREQ=MONTHLY;BYMONTHDAY=15,1', 'Monthly on day 1, 15', 'Monatlich am 1., 15.'],
	['FREQ=MONTHLY;BYMONTHDAY=-1,15', 'Monthly on day 15, last day', 'Monatlich am 15., letzten Tag'],
	['FREQ=MONTHLY;BYMONTHDAY=-1', 'Monthly on the last day', 'Monatlich am letzten Tag'],
	[
		'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1',
		'Every other month on day 1',
		'Jeden zweiten Monat am 1.'
	],
	[
		'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=-1',
		'Every other month on the last day',
		'Jeden zweiten Monat am letzten Tag'
	],
	['FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1', 'Every 3 months on day 1', 'Alle 3 Monate am 1.'],
	[
		'FREQ=MONTHLY;INTERVAL=6;BYMONTHDAY=-1',
		'Every 6 months on the last day',
		'Alle 6 Monate am letzten Tag'
	]
];

describe('scheduleRuleLabel', () => {
	test.each(WORDINGS)('%s reads "%s" in English', (rule, english) => {
		expect(label(rule)).toBe(english);
	});

	test.each(WORDINGS)('%s reads "%s" in German', (rule, _english, german) => {
		app.locale = 'de';
		expect(label(rule)).toBe(german);
	});

	test('no rule has no words', () => {
		expect(scheduleRuleLabel(null)).toBe('');
	});
});

describe('scheduleLabel', () => {
	test('a stored rule wins over the legacy fields', () => {
		expect(
			scheduleLabel({
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
				scheduleType: 'daily',
				scheduleDays: null
			})
		).toBe('Every other week: Mon, Thu');
	});

	test('the legacy fields stand in when there is no rule', () => {
		expect(scheduleLabel({ scheduleType: 'daily', scheduleDays: null })).toBe('Daily');
		expect(scheduleLabel({ scheduleType: 'every_other_day', scheduleDays: null })).toBe(
			'Every other day'
		);
		expect(scheduleLabel({ scheduleType: 'specific_days', scheduleDays: [0, 1, 3] })).toBe(
			'Mon, Wed, Sun'
		);
	});

	test('a weekly schedule without days says specific days', () => {
		expect(scheduleLabel({ scheduleType: 'weekly', scheduleDays: [] })).toBe('Specific days');
		expect(scheduleLabel({ scheduleType: 'specific_days', scheduleDays: null })).toBe(
			'Specific days'
		);
	});

	test('an unreadable rule falls back to the legacy fields', () => {
		expect(
			scheduleLabel({ scheduleRule: 'FREQ=YEARLY', scheduleType: 'daily', scheduleDays: null })
		).toBe('Daily');
	});

	test('an unknown schedule has no words', () => {
		expect(scheduleLabel({ scheduleType: 'unknown', scheduleDays: null })).toBe('');
	});
});
