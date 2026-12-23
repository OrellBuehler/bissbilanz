import { describe, test, expect } from 'vitest';
import { supplementCreateSchema, supplementUpdateSchema } from '../../src/lib/server/validation';

const VALID_UUID = '10000000-0000-4000-8000-000000000001';

const baseSupplement = {
	name: 'Vitamin D',
	scheduleType: 'daily' as const,
	ingredients: [{ foodId: VALID_UUID, servings: 1, sortOrder: 0 }]
};

const parseCreate = (reminderTimes: unknown) =>
	supplementCreateSchema.safeParse({ ...baseSupplement, reminderTimes });

describe('supplementCreateSchema reminderTimes', () => {
	test('accepts well-formed HH:MM times', () => {
		const result = parseCreate(['08:00', '20:30']);
		expect(result.success).toBe(true);
		expect(result.success && result.data.reminderTimes).toEqual(['08:00', '20:30']);
	});

	test('accepts the extremes of the 24h clock', () => {
		expect(parseCreate(['00:00', '23:59']).success).toBe(true);
	});

	test('accepts an empty array (reminders cleared) and null', () => {
		expect(parseCreate([]).success).toBe(true);
		expect(parseCreate(null).success).toBe(true);
	});

	test('is optional — omitting it leaves the supplement valid', () => {
		expect(supplementCreateSchema.safeParse(baseSupplement).success).toBe(true);
	});

	test.each([['8:00'], ['24:00'], ['08:60'], ['08:00:00'], [''], ['0800'], ['08-00'], ['ab:cd']])(
		'rejects %s',
		(bad) => {
			expect(parseCreate([bad]).success).toBe(false);
		}
	);

	test('rejects more than six times', () => {
		const seven = ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'];
		expect(parseCreate(seven).success).toBe(false);
		expect(parseCreate(seven.slice(0, 6)).success).toBe(true);
	});

	test('de-duplicates and sorts so the stored order is stable', () => {
		// iOS derives notification identifiers from these; a reshuffle on every save
		// would churn the whole pending set.
		const result = parseCreate(['20:00', '08:00', '20:00', '12:30']);
		expect(result.success).toBe(true);
		expect(result.success && result.data.reminderTimes).toEqual(['08:00', '12:30', '20:00']);
	});
});

describe('timeOfDay normalisation', () => {
	test.each([['morning'], ['noon'], ['evening']])('passes %s through on create', (value) => {
		const result = supplementCreateSchema.safeParse({ ...baseSupplement, timeOfDay: value });
		expect(result.success).toBe(true);
		expect(result.success && result.data.timeOfDay).toBe(value);
	});

	test("normalises 'anytime' to null (iOS sends the picker value verbatim)", () => {
		const create = supplementCreateSchema.safeParse({ ...baseSupplement, timeOfDay: 'anytime' });
		expect(create.success).toBe(true);
		expect(create.success && create.data.timeOfDay).toBeNull();

		const update = supplementUpdateSchema.safeParse({ timeOfDay: 'anytime' });
		expect(update.success).toBe(true);
		expect(update.success && update.data.timeOfDay).toBeNull();
	});

	test('accepts null and stays absent when omitted', () => {
		const withNull = supplementUpdateSchema.safeParse({ timeOfDay: null });
		expect(withNull.success).toBe(true);
		expect(withNull.success && withNull.data.timeOfDay).toBeNull();

		const omitted = supplementUpdateSchema.safeParse({ name: 'Renamed' });
		expect(omitted.success).toBe(true);
		expect(omitted.success && omitted.data.timeOfDay).toBeUndefined();
	});

	test('still rejects unknown values', () => {
		expect(supplementUpdateSchema.safeParse({ timeOfDay: 'midnight' }).success).toBe(false);
	});
});

describe('supplementUpdateSchema reminderTimes', () => {
	test('accepts a partial update carrying only reminderTimes', () => {
		const result = supplementUpdateSchema.safeParse({ reminderTimes: ['09:15'] });
		expect(result.success).toBe(true);
		expect(result.success && result.data.reminderTimes).toEqual(['09:15']);
	});

	test('clears reminders with an empty array', () => {
		const result = supplementUpdateSchema.safeParse({ reminderTimes: [] });
		expect(result.success).toBe(true);
		expect(result.success && result.data.reminderTimes).toEqual([]);
	});

	test('leaves reminderTimes undefined when omitted, so a PATCH cannot clobber it', () => {
		const result = supplementUpdateSchema.safeParse({ name: 'Renamed' });
		expect(result.success).toBe(true);
		expect(result.success && result.data.reminderTimes).toBeUndefined();
	});

	test('applies the same format and cardinality rules as create', () => {
		expect(supplementUpdateSchema.safeParse({ reminderTimes: ['24:00'] }).success).toBe(false);
		expect(
			supplementUpdateSchema.safeParse({
				reminderTimes: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00']
			}).success
		).toBe(false);
	});
});

describe('scheduleRule', () => {
	const withRule = (scheduleRule: unknown, extra: Record<string, unknown> = {}) => ({
		name: 'Vitamin D',
		ingredients: baseSupplement.ingredients,
		scheduleRule,
		...extra
	});

	test('create accepts a rule on its own and stores it canonical', () => {
		const result = supplementCreateSchema.safeParse(
			withRule(' rrule:freq=weekly;byday=th,mo,mo;interval=2 ')
		);
		expect(result.success).toBe(true);
		expect(result.success && result.data.scheduleRule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH');
		expect(result.success && result.data.scheduleType).toBeUndefined();
	});

	test('create still accepts the legacy schedule alone', () => {
		const result = supplementCreateSchema.safeParse(baseSupplement);
		expect(result.success).toBe(true);
		expect(result.success && result.data.scheduleRule).toBeUndefined();
	});

	test('create needs a rule or a scheduleType', () => {
		const none = supplementCreateSchema.safeParse({
			name: 'Vitamin D',
			ingredients: baseSupplement.ingredients
		});
		expect(none.success).toBe(false);
		expect(!none.success && none.error.issues[0].message).toBe(
			'scheduleRule or scheduleType is required'
		);
		expect(supplementCreateSchema.safeParse(withRule(null)).success).toBe(false);
	});

	test('a null rule beside a legacy schedule is the legacy schedule', () => {
		const result = supplementCreateSchema.safeParse({ ...baseSupplement, scheduleRule: null });
		expect(result.success).toBe(true);
		expect(result.success && result.data.scheduleRule).toBeNull();
	});

	test('the days a weekly legacy schedule needs are not asked for when a rule decides', () => {
		const legacy = { ...baseSupplement, scheduleType: 'weekly' as const };
		expect(supplementCreateSchema.safeParse(legacy).success).toBe(false);
		expect(
			supplementCreateSchema.safeParse({ ...legacy, scheduleRule: 'FREQ=WEEKLY;BYDAY=MO' }).success
		).toBe(true);
		expect(supplementCreateSchema.safeParse({ ...legacy, scheduleRule: null }).success).toBe(false);
	});

	test.each([
		['FREQ=YEARLY'],
		['FREQ=WEEKLY'],
		['FREQ=MONTHLY'],
		['FREQ=DAILY;COUNT=3'],
		['FREQ=DAILY;INTERVAL=0'],
		['FREQ=WEEKLY;INTERVAL=53;BYDAY=MO'],
		['FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=1'],
		['FREQ=WEEKLY;BYDAY=1MO'],
		['FREQ=MONTHLY;BYMONTHDAY=32'],
		['every second week'],
		[''],
		['FREQ=DAILY;'.repeat(20)]
	])('refuses %j, and the message names the grammar', (rule) => {
		for (const result of [
			supplementCreateSchema.safeParse(withRule(rule)),
			supplementUpdateSchema.safeParse({ scheduleRule: rule })
		]) {
			expect(result.success).toBe(false);
			const message = !result.success ? result.error.issues[0].message : '';
			expect(message).toMatch(
				/FREQ=DAILY.*FREQ=WEEKLY.*FREQ=MONTHLY.*INTERVAL.*BYDAY.*BYMONTHDAY/s
			);
			expect(message).toContain('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH');
		}
	});

	test('refuses a rule that is not text', () => {
		expect(supplementCreateSchema.safeParse(withRule(7)).success).toBe(false);
		expect(supplementUpdateSchema.safeParse({ scheduleRule: ['FREQ=DAILY'] }).success).toBe(false);
	});

	test('update accepts a rule, clears it with null and leaves it undefined when omitted', () => {
		const set = supplementUpdateSchema.safeParse({ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=-1,1' });
		expect(set.success && set.data.scheduleRule).toBe('FREQ=MONTHLY;BYMONTHDAY=1,-1');
		const cleared = supplementUpdateSchema.safeParse({ scheduleRule: null });
		expect(cleared.success && cleared.data.scheduleRule).toBeNull();
		const omitted = supplementUpdateSchema.safeParse({ name: 'Renamed' });
		expect(omitted.success && omitted.data.scheduleRule).toBeUndefined();
	});
});
