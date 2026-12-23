import { describe, expect, test, vi } from 'vitest';
import { ApiError } from '$lib/server/errors';

vi.mock('$lib/server/db', () => ({
	getDB: () => {
		throw new Error('no database in this test');
	},
	withDbRetry: <T>(fn: () => Promise<T>) => fn()
}));

const { resolveScheduleWrite } = await import('$lib/server/supplements');

type Stored = Parameters<typeof resolveScheduleWrite>[1];

const everyOtherWeek: NonNullable<Stored> = {
	scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
	scheduleType: 'specific_days',
	scheduleDays: [1, 4]
};
const everyThirdDay: NonNullable<Stored> = {
	scheduleRule: 'FREQ=DAILY;INTERVAL=3',
	scheduleType: 'daily',
	scheduleDays: null
};
const legacyOnly = (
	scheduleType: NonNullable<Stored>['scheduleType'],
	scheduleDays: number[] | null
): NonNullable<Stored> => ({ scheduleRule: null, scheduleType, scheduleDays });

const refused = (write: () => unknown) => {
	try {
		write();
	} catch (error) {
		expect(error).toBeInstanceOf(ApiError);
		expect((error as ApiError).status).toBe(400);
		return (error as ApiError).message;
	}
	throw new Error('expected the write to be refused');
};

describe('resolveScheduleWrite on create', () => {
	test('a rule decides: stored canonical, legacy fields derived from it', () => {
		expect(resolveScheduleWrite({ scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,MO' })).toEqual({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4]
		});
		expect(resolveScheduleWrite({ scheduleRule: 'FREQ=DAILY;INTERVAL=2' })).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
		expect(resolveScheduleWrite({ scheduleRule: 'FREQ=DAILY;INTERVAL=3' })).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=3',
			scheduleType: 'daily',
			scheduleDays: null
		});
		expect(resolveScheduleWrite({ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=-1,15' })).toEqual({
			scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=15,-1',
			scheduleType: 'daily',
			scheduleDays: null
		});
	});

	test('reads a rule leniently', () => {
		expect(resolveScheduleWrite({ scheduleRule: 'rrule:freq=daily;interval=1' }).scheduleRule).toBe(
			'FREQ=DAILY'
		);
	});

	test('ignores legacy fields sent beside a rule', () => {
		expect(
			resolveScheduleWrite({
				scheduleRule: 'FREQ=WEEKLY;BYDAY=FR',
				scheduleType: 'daily',
				scheduleDays: [1, 2]
			})
		).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=FR',
			scheduleType: 'specific_days',
			scheduleDays: [5]
		});
	});

	test('legacy fields are stored as sent with the rule they describe', () => {
		expect(resolveScheduleWrite({ scheduleType: 'daily' })).toEqual({
			scheduleRule: 'FREQ=DAILY',
			scheduleType: 'daily',
			scheduleDays: null
		});
		expect(resolveScheduleWrite({ scheduleType: 'every_other_day', scheduleRule: null })).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
		expect(resolveScheduleWrite({ scheduleType: 'weekly', scheduleDays: [5, 1] })).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,FR',
			scheduleType: 'weekly',
			scheduleDays: [5, 1]
		});
	});

	test('a weekly legacy schedule needs days', () => {
		expect(refused(() => resolveScheduleWrite({ scheduleType: 'specific_days' }))).toMatch(
			/scheduleDays/
		);
		expect(
			refused(() => resolveScheduleWrite({ scheduleType: 'weekly', scheduleDays: [] }))
		).toMatch(/scheduleDays/);
	});

	test('needs a rule or a schedule type', () => {
		expect(refused(() => resolveScheduleWrite({}))).toMatch(/scheduleRule or scheduleType/);
		expect(refused(() => resolveScheduleWrite({ scheduleRule: null }))).toMatch(
			/scheduleRule or scheduleType/
		);
		expect(refused(() => resolveScheduleWrite({ scheduleDays: [1] }))).toMatch(
			/scheduleRule or scheduleType/
		);
	});

	test('refuses a rule it cannot read', () => {
		expect(refused(() => resolveScheduleWrite({ scheduleRule: 'FREQ=YEARLY' }))).toMatch(
			/recurrence rule/
		);
	});
});

describe('resolveScheduleWrite on update', () => {
	test('a rule replaces the stored schedule', () => {
		expect(
			resolveScheduleWrite({ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1,15' }, everyOtherWeek)
		).toEqual({
			scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1,15',
			scheduleType: 'daily',
			scheduleDays: null
		});
	});

	test('a rule beats legacy fields sent beside it', () => {
		expect(
			resolveScheduleWrite(
				{ scheduleRule: 'FREQ=DAILY;INTERVAL=2', scheduleType: 'weekly', scheduleDays: [3] },
				everyOtherWeek
			)
		).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
	});

	test('without a schedule in the request the stored one stays', () => {
		expect(resolveScheduleWrite({}, everyOtherWeek)).toBeNull();
		expect(resolveScheduleWrite({ scheduleRule: null }, everyOtherWeek)).toBeNull();
		expect(resolveScheduleWrite({ scheduleRule: undefined }, everyOtherWeek)).toBeNull();
	});

	test('an old app resaving the schedule it was shown keeps the stored rule', () => {
		expect(
			resolveScheduleWrite({ scheduleType: 'specific_days', scheduleDays: [1, 4] }, everyOtherWeek)
		).toEqual({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4]
		});
	});

	test('weekly and specific_days are the same schedule, and days are compared as sets', () => {
		expect(
			resolveScheduleWrite({ scheduleType: 'weekly', scheduleDays: [4, 1, 4] }, everyOtherWeek)
		).toEqual({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'weekly',
			scheduleDays: [4, 1, 4]
		});
	});

	test('an old app resaving a daily schedule keeps an every-third-day rule', () => {
		expect(resolveScheduleWrite({ scheduleType: 'daily' }, everyThirdDay)).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=3',
			scheduleType: 'daily',
			scheduleDays: null
		});
		expect(
			resolveScheduleWrite({ scheduleType: 'daily', scheduleDays: [] }, everyThirdDay)
		).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=3',
			scheduleType: 'daily',
			scheduleDays: []
		});
	});

	test('an old app that changes the days replaces the rule', () => {
		expect(
			resolveScheduleWrite({ scheduleType: 'specific_days', scheduleDays: [1, 5] }, everyOtherWeek)
		).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,FR',
			scheduleType: 'specific_days',
			scheduleDays: [1, 5]
		});
	});

	test('an old app that changes the type replaces the rule', () => {
		expect(resolveScheduleWrite({ scheduleType: 'every_other_day' }, everyThirdDay)).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
		expect(
			resolveScheduleWrite({ scheduleType: 'daily', scheduleDays: null }, everyOtherWeek)
		).toEqual({
			scheduleRule: 'FREQ=DAILY',
			scheduleType: 'daily',
			scheduleDays: null
		});
	});

	test('a lone scheduleType is merged with the stored days', () => {
		expect(resolveScheduleWrite({ scheduleType: 'weekly' }, everyOtherWeek)).toEqual({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'weekly',
			scheduleDays: [1, 4]
		});
		expect(resolveScheduleWrite({ scheduleType: 'weekly' }, legacyOnly('daily', [3, 6]))).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=WE,SA',
			scheduleType: 'weekly',
			scheduleDays: [3, 6]
		});
	});

	test('a lone scheduleDays is merged with the stored type', () => {
		expect(resolveScheduleWrite({ scheduleDays: [2] }, everyOtherWeek)).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=TU',
			scheduleType: 'specific_days',
			scheduleDays: [2]
		});
		expect(resolveScheduleWrite({ scheduleDays: [2] }, everyThirdDay)).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=3',
			scheduleType: 'daily',
			scheduleDays: [2]
		});
	});

	test('a weekly type with no days anywhere is refused', () => {
		expect(
			refused(() => resolveScheduleWrite({ scheduleType: 'weekly' }, legacyOnly('daily', null)))
		).toMatch(/scheduleDays/);
		expect(refused(() => resolveScheduleWrite({ scheduleDays: [] }, everyOtherWeek))).toMatch(
			/scheduleDays/
		);
	});

	test('an explicit null rule re-derives the schedule from the legacy fields', () => {
		expect(
			resolveScheduleWrite(
				{ scheduleRule: null, scheduleType: 'specific_days', scheduleDays: [1, 4] },
				everyOtherWeek
			)
		).toEqual({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4]
		});
	});

	test('a row without a stored rule gets the one its legacy fields describe', () => {
		expect(resolveScheduleWrite({ scheduleType: 'daily' }, legacyOnly('daily', null))).toEqual({
			scheduleRule: 'FREQ=DAILY',
			scheduleType: 'daily',
			scheduleDays: null
		});
		expect(
			resolveScheduleWrite({ scheduleType: 'every_other_day' }, legacyOnly('every_other_day', null))
		).toEqual({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
	});

	test('an unreadable stored rule is replaced by the legacy schedule', () => {
		expect(
			resolveScheduleWrite(
				{ scheduleType: 'daily' },
				{ scheduleRule: 'FREQ=YEARLY', scheduleType: 'daily', scheduleDays: null }
			)
		).toEqual({ scheduleRule: 'FREQ=DAILY', scheduleType: 'daily', scheduleDays: null });
	});

	test('a stored rule whose legacy fields cannot be read is replaced too', () => {
		expect(
			resolveScheduleWrite(
				{ scheduleType: 'daily' },
				{ scheduleRule: 'FREQ=DAILY;INTERVAL=3', scheduleType: 'weekly', scheduleDays: null }
			)
		).toEqual({ scheduleRule: 'FREQ=DAILY', scheduleType: 'daily', scheduleDays: null });
	});
});
