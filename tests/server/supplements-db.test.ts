import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import {
	TEST_USER,
	TEST_SUPPLEMENT,
	VALID_SUPPLEMENT_PAYLOAD,
	VALID_MULTI_SUPPLEMENT_PAYLOAD
} from '../helpers/fixtures';

const { db, setResult, setError, reset, queueResults, getCalls } = createMockDB();
const schema = await import('$lib/server/schema');

vi.mock('$lib/server/db', () => ({
	getDB: () => db,
	withDbRetry: <T>(fn: () => Promise<T>) => fn(),
	...Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, value]))
}));

vi.mock('$lib/utils/dates', async () => {
	const realDates = await vi.importActual<typeof import('$lib/utils/dates')>('$lib/utils/dates');
	return {
		...realDates,
		today: () => '2026-02-17',
		yesterday: () => '2026-02-16'
	};
});

const {
	listSupplements,
	getSupplementById,
	createSupplement,
	updateSupplement,
	deleteSupplement,
	logSupplement,
	unlogSupplement,
	getLogsForDate,
	getLogsForRange,
	getSupplementChecklist
} = await import('$lib/server/supplements');

const callArgs = (method: string) =>
	getCalls()
		.filter((call) => call.method === method)
		.map((call) => call.args[0]);

const insertedSupplement = () =>
	callArgs('values').find((args) => args && !Array.isArray(args) && 'scheduleType' in args);

const insertedFoods = () =>
	callArgs('values').filter((args) => args && !Array.isArray(args) && 'servingSize' in args);

const inlineFood = (name: string, ingredientsText: string) => ({
	name,
	servingSize: 1,
	servingUnit: 'g',
	calories: 0,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0,
	ingredientsText
});

const everyOtherWeekRow = {
	...TEST_SUPPLEMENT,
	scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
	scheduleType: 'specific_days' as const,
	scheduleDays: [1, 4]
};

describe('supplements-db', () => {
	beforeEach(() => {
		reset();
	});

	describe('listSupplements', () => {
		test('returns active supplements for user', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await listSupplements(TEST_USER.id);
			expect(result.length).toBe(1);
			expect(result[0].name).toBe('Vitamin D3');
			expect(result[0].id).toBe(TEST_SUPPLEMENT.id);
		});

		test('returns all supplements when activeOnly is false', async () => {
			const inactive = { ...TEST_SUPPLEMENT, isActive: false };
			setResult([TEST_SUPPLEMENT, inactive]);
			const result = await listSupplements(TEST_USER.id, false);
			expect(result.length).toBe(2);
		});

		test('returns empty array when no supplements exist', async () => {
			setResult([]);
			const result = await listSupplements(TEST_USER.id);
			expect(result).toEqual([]);
		});

		test('supplements include ingredients array', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await listSupplements(TEST_USER.id);
			expect(Array.isArray(result[0].ingredients)).toBe(true);
		});

		test('normalises a missing reminderTimes column to null', async () => {
			// Rows written before the reminder_times migration come back without the key.
			setResult([TEST_SUPPLEMENT]);
			const result = await listSupplements(TEST_USER.id);
			expect(result[0].reminderTimes).toBeNull();
		});

		test('passes stored reminder times through untouched', async () => {
			setResult([{ ...TEST_SUPPLEMENT, reminderTimes: ['08:00', '20:00'] }]);
			const result = await listSupplements(TEST_USER.id);
			expect(result[0].reminderTimes).toEqual(['08:00', '20:00']);
		});
	});

	describe('the schedule rule of a listed supplement', () => {
		const listed = async (row: Record<string, unknown>) => {
			setResult([{ ...TEST_SUPPLEMENT, ...row }]);
			return (await listSupplements(TEST_USER.id))[0].scheduleRule;
		};

		test('is the stored rule in canonical form', async () => {
			expect(
				await listed({
					...everyOtherWeekRow,
					scheduleRule: 'rrule:freq=weekly;byday=th,mo;interval=2'
				})
			).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH');
		});

		test('is derived from the legacy fields when none is stored', async () => {
			expect(await listed({ scheduleType: 'daily' })).toBe('FREQ=DAILY');
			expect(await listed({ scheduleType: 'every_other_day' })).toBe('FREQ=DAILY;INTERVAL=2');
			expect(await listed({ scheduleType: 'specific_days', scheduleDays: [4, 1] })).toBe(
				'FREQ=WEEKLY;BYDAY=MO,TH'
			);
		});

		test('falls back to the legacy fields when the stored rule cannot be read', async () => {
			expect(await listed({ scheduleRule: 'FREQ=YEARLY', scheduleType: 'every_other_day' })).toBe(
				'FREQ=DAILY;INTERVAL=2'
			);
		});

		test('stays null when neither the rule nor the legacy fields can be read', async () => {
			expect(await listed({ scheduleType: 'weekly', scheduleDays: null })).toBeNull();
		});
	});

	describe('getSupplementById', () => {
		test('returns supplement when found', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await getSupplementById(TEST_USER.id, TEST_SUPPLEMENT.id);
			expect(result).not.toBeNull();
			expect(result!.name).toBe('Vitamin D3');
			expect(Array.isArray(result!.ingredients)).toBe(true);
		});

		test('returns null when not found', async () => {
			setResult([]);
			const result = await getSupplementById(TEST_USER.id, 'nonexistent-id');
			expect(result).toBeNull();
		});

		test('reports the rule of the schedule', async () => {
			setResult([everyOtherWeekRow]);
			expect((await getSupplementById(TEST_USER.id, TEST_SUPPLEMENT.id))!.scheduleRule).toBe(
				'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH'
			);
			setResult([TEST_SUPPLEMENT]);
			expect((await getSupplementById(TEST_USER.id, TEST_SUPPLEMENT.id))!.scheduleRule).toBe(
				'FREQ=DAILY'
			);
		});
	});

	describe('createSupplement', () => {
		test('creates supplement with ingredient-backed foods', async () => {
			// Mock returns a supplement row for all inserts; ingredient FK resolution
			// just needs any non-empty food lookup result.
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, VALID_SUPPLEMENT_PAYLOAD);
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.name).toBe('Vitamin D3');
			}
		});

		test('creates multi-ingredient supplement', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, VALID_MULTI_SUPPLEMENT_PAYLOAD);
			expect(result.success).toBe(true);
		});

		test('accepts reminder times', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				reminderTimes: ['20:00', '08:00']
			});
			expect(result.success).toBe(true);
		});

		test('rejects a malformed reminder time', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				reminderTimes: ['8:00']
			});
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.name).toBe('ZodError');
			}
		});

		test('rejects more than six reminder times', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				reminderTimes: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00']
			});
			expect(result.success).toBe(false);
		});

		test('stores the dose of an ingredient named after a nutrient as its amount', async () => {
			setResult([TEST_SUPPLEMENT]);
			await createSupplement(TEST_USER.id, VALID_MULTI_SUPPLEMENT_PAYLOAD);
			expect(insertedFoods()).toMatchObject([
				{ name: 'Vitamin A', kind: 'supplement', vitaminA: 800 },
				{ name: 'Vitamin C', vitaminC: 80, vitaminA: null },
				{ name: 'Zinc', zinc: 10 }
			]);
		});

		test('leaves an ingredient that states its nutrients as sent', async () => {
			setResult([TEST_SUPPLEMENT]);
			await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				ingredients: [
					{ food: { ...inlineFood('Omega-3', '1000 mg'), omega3: 0.3, vitaminE: 2 }, servings: 1 }
				]
			});
			expect(insertedFoods()).toMatchObject([{ omega3: 0.3, vitaminE: 2 }]);
		});

		test('returns validation error for missing name', async () => {
			const result = await createSupplement(TEST_USER.id, {
				scheduleType: 'daily',
				ingredients: [{ foodId: 'abc' }]
			});
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.name).toBe('ZodError');
			}
		});

		test('returns validation error for missing scheduleType', async () => {
			const result = await createSupplement(TEST_USER.id, {
				name: 'Vitamin D3',
				ingredients: [{ foodId: '10000000-0000-4000-8000-000000000099' }]
			});
			expect(result.success).toBe(false);
		});

		test('requires at least one ingredient', async () => {
			const result = await createSupplement(TEST_USER.id, {
				name: 'Empty',
				scheduleType: 'daily',
				ingredients: []
			});
			expect(result.success).toBe(false);
		});

		test('rejects ingredient with neither foodId nor food', async () => {
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				ingredients: [{ servings: 1 }]
			});
			expect(result.success).toBe(false);
		});

		test('rejects ingredient with both foodId and food', async () => {
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				ingredients: [
					{
						foodId: '10000000-0000-4000-8000-000000000099',
						food: {
							name: 'X',
							servingSize: 1,
							servingUnit: 'g',
							calories: 0,
							protein: 0,
							carbs: 0,
							fat: 0,
							fiber: 0
						}
					}
				]
			});
			expect(result.success).toBe(false);
		});

		test('requires scheduleDays for weekly type', async () => {
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				scheduleType: 'weekly'
			});
			expect(result.success).toBe(false);
		});

		test('requires scheduleDays for specific_days type', async () => {
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				scheduleType: 'specific_days'
			});
			expect(result.success).toBe(false);
		});

		test('accepts weekly schedule with scheduleDays', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				scheduleType: 'weekly',
				scheduleDays: [1, 3, 5]
			});
			expect(result.success).toBe(true);
		});

		describe('schedule rule', () => {
			const ruleCreate = (extra: Record<string, unknown>) => {
				const { scheduleType: _type, ...rest } = VALID_SUPPLEMENT_PAYLOAD;
				return createSupplement(TEST_USER.id, { ...rest, ...extra });
			};

			test('stores a rule canonical, with the legacy approximation beside it', async () => {
				setResult([TEST_SUPPLEMENT]);
				const result = await ruleCreate({
					scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,MO',
					scheduleStartDate: '2026-02-02'
				});
				expect(result.success).toBe(true);
				expect(insertedSupplement()).toMatchObject({
					scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
					scheduleType: 'specific_days',
					scheduleDays: [1, 4],
					scheduleStartDate: '2026-02-02'
				});
			});

			test('a rule needs no scheduleType, and decides over one that is sent', async () => {
				setResult([TEST_SUPPLEMENT]);
				const result = await ruleCreate({
					scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1,15',
					scheduleType: 'weekly'
				});
				expect(result.success).toBe(true);
				expect(insertedSupplement()).toMatchObject({
					scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1,15',
					scheduleType: 'daily',
					scheduleDays: null
				});
			});

			test('legacy fields alone are stored with the rule they describe', async () => {
				setResult([TEST_SUPPLEMENT]);
				await createSupplement(TEST_USER.id, {
					...VALID_SUPPLEMENT_PAYLOAD,
					scheduleType: 'every_other_day'
				});
				expect(insertedSupplement()).toMatchObject({
					scheduleRule: 'FREQ=DAILY;INTERVAL=2',
					scheduleType: 'every_other_day',
					scheduleDays: null
				});
			});

			test('answers with the rule of the stored row', async () => {
				setResult([everyOtherWeekRow]);
				const result = await ruleCreate({ scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH' });
				expect(result.success && result.data.scheduleRule).toBe(
					'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH'
				);
			});

			test('refuses a rule it cannot read, naming the grammar', async () => {
				const result = await ruleCreate({ scheduleRule: 'FREQ=YEARLY' });
				expect(result.success).toBe(false);
				expect(!result.success && result.error.message).toMatch(/FREQ=DAILY.*BYDAY.*BYMONTHDAY/s);
			});

			test('needs a rule or a schedule type', async () => {
				expect((await ruleCreate({})).success).toBe(false);
				expect((await ruleCreate({ scheduleRule: null })).success).toBe(false);
			});
		});

		test('rejects invalid scheduleType', async () => {
			const result = await createSupplement(TEST_USER.id, {
				...VALID_SUPPLEMENT_PAYLOAD,
				scheduleType: 'biweekly'
			});
			expect(result.success).toBe(false);
		});

		test('returns error when db throws', async () => {
			setError(new Error('DB connection failed'));
			const result = await createSupplement(TEST_USER.id, VALID_SUPPLEMENT_PAYLOAD);
			expect(result.success).toBe(false);
		});
	});

	describe('updateSupplement', () => {
		test('updates supplement name', async () => {
			const updated = { ...TEST_SUPPLEMENT, name: 'Vitamin D3 + K2' };
			setResult([updated]);
			const result = await updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, {
				name: 'Vitamin D3 + K2'
			});
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data?.name).toBe('Vitamin D3 + K2');
			}
		});

		test('deactivates supplement', async () => {
			const updated = { ...TEST_SUPPLEMENT, isActive: false };
			setResult([updated]);
			const result = await updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, {
				isActive: false
			});
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data?.isActive).toBe(false);
			}
		});

		test('returns undefined when supplement not found', async () => {
			setResult([]);
			const result = await updateSupplement(TEST_USER.id, 'nonexistent-id', {
				name: 'New Name'
			});
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data).toBeUndefined();
			}
		});

		test('returns error when db throws', async () => {
			setError(new Error('DB connection failed'));
			const result = await updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, {
				name: 'New Name'
			});
			expect(result.success).toBe(false);
		});

		test('rejects empty ingredients array', async () => {
			const result = await updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, {
				ingredients: []
			});
			expect(result.success).toBe(false);
		});

		describe('ingredients', () => {
			const stored = (food: Record<string, unknown>) => ({
				id: 'ingredient',
				supplementId: TEST_SUPPLEMENT.id,
				foodId: food.id,
				servings: 1,
				sortOrder: 0,
				food: { ...inlineFood('Magnesium', '450 mg'), kind: 'supplement', ...food }
			});
			const save = (current: unknown[], ingredients: unknown[], ...rest: unknown[]) => {
				queueResults([[TEST_SUPPLEMENT], current, [], ...rest]);
				return updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, { ingredients });
			};
			const linkedFoodIds = () =>
				callArgs('values')
					.filter(Array.isArray)
					.flat()
					.map((row) => row.foodId);
			const FOOD_ID = '10000000-0000-4000-8000-000000000071';

			test('an app that resends an unchanged ingredient keeps its food and nutrients', async () => {
				await save(
					[stored({ id: FOOD_ID, magnesium: 450, zinc: 1 })],
					[{ food: inlineFood('Magnesium', '450.0 mg'), servings: 1 }]
				);
				expect(linkedFoodIds()).toEqual([FOOD_ID]);
				expect(insertedFoods()).toEqual([]);
				expect(callArgs('set')).toHaveLength(1);
			});

			test('a changed dose gets a food of its own', async () => {
				await save(
					[stored({ id: FOOD_ID, magnesium: 450 })],
					[{ food: inlineFood('Magnesium', '300 mg'), servings: 1 }],
					[{ id: 'new-food' }]
				);
				expect(insertedFoods()).toMatchObject([{ name: 'Magnesium', magnesium: 300 }]);
				expect(linkedFoodIds()).toEqual(['new-food']);
			});

			test('new nutrients for the same name and dose replace the food', async () => {
				await save(
					[stored({ id: FOOD_ID, name: 'Omega3', ingredientsText: '2 capsules' })],
					[{ food: { ...inlineFood('Omega3', '2 capsules'), omega3: 0.6 }, servings: 1 }],
					[{ id: 'new-food' }]
				);
				expect(insertedFoods()).toMatchObject([{ name: 'Omega3', omega3: 0.6 }]);
			});

			test('a kept food that says nothing yet gets the amount its dose spells out', async () => {
				await save(
					[stored({ id: FOOD_ID })],
					[{ food: inlineFood('Magnesium', '450 mg'), servings: 1 }]
				);
				expect(callArgs('set').at(-1)).toEqual({ magnesium: 450 });
				expect(linkedFoodIds()).toEqual([FOOD_ID]);
			});

			test('a food named by its id gets it too, unless it is a regular food', async () => {
				const food = { ...inlineFood('Zinc', '10 mg'), id: FOOD_ID };
				await save([], [{ foodId: FOOD_ID }], [{ ...food, kind: 'supplement' }]);
				expect(callArgs('set').at(-1)).toEqual({ zinc: 10 });
				reset();
				await save([], [{ foodId: FOOD_ID }], [{ ...food, kind: 'food' }]);
				expect(callArgs('set')).toHaveLength(1);
			});
		});

		describe('schedule', () => {
			const update = (payload: Record<string, unknown>) =>
				updateSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, payload);
			const lastSet = () => callArgs('set').at(-1);
			const selects = () => callArgs('select').length;

			test('a rule replaces the schedule and its legacy approximation', async () => {
				queueResults([
					[everyOtherWeekRow],
					[{ ...TEST_SUPPLEMENT, scheduleRule: 'FREQ=DAILY;INTERVAL=3' }]
				]);
				const result = await update({ scheduleRule: 'rrule:freq=daily;interval=3' });
				expect(lastSet()).toMatchObject({
					scheduleRule: 'FREQ=DAILY;INTERVAL=3',
					scheduleType: 'daily',
					scheduleDays: null
				});
				expect(result.success && result.data?.scheduleRule).toBe('FREQ=DAILY;INTERVAL=3');
			});

			test('an old app resaving the schedule it was shown keeps the stored rule', async () => {
				queueResults([[everyOtherWeekRow], [everyOtherWeekRow]]);
				await update({ scheduleType: 'weekly', scheduleDays: [4, 1], name: 'Renamed' });
				expect(lastSet()).toMatchObject({
					scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
					scheduleType: 'weekly',
					scheduleDays: [4, 1],
					name: 'Renamed'
				});
			});

			test('an old app that changes the days replaces the rule', async () => {
				queueResults([[everyOtherWeekRow], [everyOtherWeekRow]]);
				await update({ scheduleType: 'specific_days', scheduleDays: [1, 5] });
				expect(lastSet()).toMatchObject({
					scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,FR',
					scheduleDays: [1, 5]
				});
			});

			test('a lone scheduleDays is merged with the stored type', async () => {
				queueResults([[everyOtherWeekRow], [everyOtherWeekRow]]);
				await update({ scheduleDays: [2] });
				expect(lastSet()).toMatchObject({
					scheduleRule: 'FREQ=WEEKLY;BYDAY=TU',
					scheduleType: 'specific_days',
					scheduleDays: [2]
				});
			});

			test('an explicit null rule re-derives from the legacy fields', async () => {
				queueResults([[everyOtherWeekRow], [everyOtherWeekRow]]);
				await update({ scheduleRule: null, scheduleType: 'specific_days', scheduleDays: [1, 4] });
				expect(lastSet()).toMatchObject({ scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,TH' });
			});

			test('a request without a schedule leaves it alone, and does not read it', async () => {
				setResult([everyOtherWeekRow]);
				await update({ scheduleStartDate: '2026-03-02', scheduleRule: null });
				const set = lastSet();
				expect(set).toMatchObject({ scheduleStartDate: '2026-03-02' });
				expect(set).not.toHaveProperty('scheduleRule');
				expect(set).not.toHaveProperty('scheduleType');
				expect(set).not.toHaveProperty('scheduleDays');
				expect(selects()).toBe(1);
			});

			test('a schedule change on a supplement that is not there finds nothing', async () => {
				queueResults([[]]);
				const result = await update({ scheduleRule: 'FREQ=DAILY' });
				expect(result.success && result.data).toBeUndefined();
				expect(callArgs('update')).toHaveLength(0);
			});

			test('refuses a weekly schedule with no days, stored or sent', async () => {
				queueResults([[{ ...TEST_SUPPLEMENT, scheduleType: 'daily', scheduleDays: null }]]);
				const result = await update({ scheduleType: 'weekly' });
				expect(result.success).toBe(false);
				expect(!result.success && result.error.message).toMatch(/scheduleDays/);
			});

			test('refuses a rule it cannot read, naming the grammar', async () => {
				const result = await update({ scheduleRule: 'FREQ=WEEKLY' });
				expect(result.success).toBe(false);
				expect(!result.success && result.error.message).toMatch(/BYDAY/);
			});

			test('answers with the rule derived for a row without one', async () => {
				queueResults([
					[{ ...TEST_SUPPLEMENT, scheduleType: 'every_other_day', scheduleRule: null }],
					[{ ...TEST_SUPPLEMENT, scheduleType: 'every_other_day', scheduleRule: null }]
				]);
				const result = await update({ name: 'Renamed' });
				expect(result.success && result.data?.scheduleRule).toBe('FREQ=DAILY;INTERVAL=2');
			});
		});
	});

	describe('deleteSupplement', () => {
		test('deletes supplement without throwing', async () => {
			// setResult([]) — the in-transaction SELECT of backing food ids returns an
			// empty array, skipping the reap step; delete runs and the call returns.
			setResult([]);
			await deleteSupplement(TEST_USER.id, TEST_SUPPLEMENT.id);
		});
	});

	describe('logSupplement', () => {
		test('returns error when supplement has no ingredients (= not found)', async () => {
			setResult([]);
			const result = await logSupplement(TEST_USER.id, 'nonexistent-id', '2026-02-17');
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.message).toBe('Supplement not found');
			}
		});

		test('returns error when db throws', async () => {
			setError(new Error('DB connection failed'));
			const result = await logSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, '2026-02-17');
			expect(result.success).toBe(false);
		});

		test('writes the ingredients with ascending ids, so lists keep their order', async () => {
			const takenAt = new Date('2026-02-17T07:00:00Z');
			const foodIds = ['f3', 'f1', 'f5', 'f2', 'f4'];
			queueResults([
				[...foodIds, 'f3'].map((foodId) => ({ foodId, servings: 1 })),
				[],
				[{ id: 'e1', eatenAt: takenAt }]
			]);
			const result = await logSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, '2026-02-17');
			expect(result).toMatchObject({ success: true, data: { takenAt, entryIds: ['e1'] } });

			const rows = callArgs('values')[0] as { id: string; foodId: string; servings: number }[];
			expect(rows.map((row) => row.foodId)).toEqual(foodIds);
			expect(rows.map((row) => row.servings)).toEqual([2, 1, 1, 1, 1]);
			const ids = rows.map((row) => row.id);
			expect(ids).toEqual([...new Set(ids)].sort());
		});
	});

	describe('unlogSupplement', () => {
		test('does not throw', async () => {
			setResult(undefined);
			await unlogSupplement(TEST_USER.id, TEST_SUPPLEMENT.id, '2026-02-17');
		});
	});

	describe('getLogsForDate', () => {
		test('returns empty array when no logs', async () => {
			setResult([]);
			const result = await getLogsForDate(TEST_USER.id, '2026-02-17');
			expect(result).toEqual([]);
		});
	});

	describe('getLogsForRange', () => {
		test('returns empty array when no logs in range', async () => {
			setResult([]);
			const result = await getLogsForRange(TEST_USER.id, '2026-01-01', '2026-01-31');
			expect(result).toEqual([]);
		});
	});

	describe('getSupplementChecklist', () => {
		test('returns due supplements with taken=false when not logged', async () => {
			setResult([TEST_SUPPLEMENT]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
			expect(Array.isArray(result)).toBe(true);
			expect(result.length).toBe(1);
			expect(result[0].supplement.id).toBe(TEST_SUPPLEMENT.id);
			expect(result[0].taken).toBe(false);
			expect(result[0].takenAt).toBeNull();
		});

		test('returns empty array when no active supplements', async () => {
			setResult([]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
			expect(result).toEqual([]);
		});

		test('filters out supplements not due on the given date', async () => {
			const mondayOnly = {
				...TEST_SUPPLEMENT,
				scheduleType: 'specific_days' as const,
				scheduleDays: [1]
			};
			setResult([mondayOnly]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
			expect(result).toEqual([]);
		});

		test('includes supplements due on the given day of week', async () => {
			const tuesdaySupplement = {
				...TEST_SUPPLEMENT,
				id: '10000000-0000-4000-8000-000000000065',
				scheduleType: 'specific_days' as const,
				scheduleDays: [2]
			};
			setResult([tuesdaySupplement]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
			expect(result.length).toBe(1);
			expect(result[0].supplement.id).toBe(tuesdaySupplement.id);
		});

		test('handles every_other_day schedule (even diff = due)', async () => {
			const everyOtherDay = {
				...TEST_SUPPLEMENT,
				scheduleType: 'every_other_day' as const,
				scheduleStartDate: '2026-02-01'
			};
			setResult([everyOtherDay]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
			expect(result.length).toBe(1);
		});

		describe('with a recurrence rule', () => {
			// 2026-02-17 is a Tuesday.
			const onDay = async (row: Record<string, unknown>, day = '2026-02-17') => {
				setResult([{ ...TEST_SUPPLEMENT, ...row }]);
				return (await getSupplementChecklist(TEST_USER.id, day)).length === 1;
			};
			const everyOtherTuesday = {
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU',
				scheduleType: 'specific_days' as const,
				scheduleDays: [2]
			};

			test('lists a supplement every second week, counted from the start week', async () => {
				expect(await onDay({ ...everyOtherTuesday, scheduleStartDate: '2026-02-03' })).toBe(true);
				expect(await onDay({ ...everyOtherTuesday, scheduleStartDate: '2026-02-10' })).toBe(false);
				expect(
					await onDay({ ...everyOtherTuesday, scheduleStartDate: '2026-02-03' }, '2026-02-24')
				).toBe(false);
				expect(
					await onDay({ ...everyOtherTuesday, scheduleStartDate: '2026-02-03' }, '2026-03-03')
				).toBe(true);
			});

			test('the rule decides over the legacy fields beside it', async () => {
				expect(
					await onDay({ ...everyOtherTuesday, scheduleStartDate: '2026-02-10', scheduleDays: [2] })
				).toBe(false);
				expect(
					await onDay({ ...everyOtherTuesday, scheduleRule: null, scheduleStartDate: '2026-02-10' })
				).toBe(true);
			});

			test('lists a monthly supplement on its days, the last day included', async () => {
				const monthly = {
					scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=17,-1',
					scheduleType: 'daily' as const
				};
				expect(await onDay(monthly)).toBe(true);
				expect(await onDay(monthly, '2026-02-28')).toBe(true);
				expect(await onDay(monthly, '2026-02-27')).toBe(false);
			});

			test('counts months from the start date for an interval', async () => {
				const everyOtherMonth = {
					scheduleRule: 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=17',
					scheduleType: 'daily' as const
				};
				expect(await onDay({ ...everyOtherMonth, scheduleStartDate: '2025-12-01' })).toBe(true);
				expect(await onDay({ ...everyOtherMonth, scheduleStartDate: '2026-01-01' })).toBe(false);
			});

			test('offers the rule on each listed supplement', async () => {
				setResult([
					{ ...TEST_SUPPLEMENT, scheduleType: 'every_other_day', scheduleStartDate: '2026-02-01' }
				]);
				const [item] = await getSupplementChecklist(TEST_USER.id, '2026-02-17');
				expect(item.supplement.scheduleRule).toBe('FREQ=DAILY;INTERVAL=2');
			});
		});

		test('handles every_other_day schedule (odd diff = not due)', async () => {
			const everyOtherDay = {
				...TEST_SUPPLEMENT,
				scheduleType: 'every_other_day' as const,
				scheduleStartDate: '2026-02-01'
			};
			setResult([everyOtherDay]);
			const result = await getSupplementChecklist(TEST_USER.id, '2026-02-18');
			expect(result).toEqual([]);
		});
	});
});
