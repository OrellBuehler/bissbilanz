import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import { TEST_USER } from '../helpers/fixtures';

const { db, setResult, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', async () => {
	const schema = await import('$lib/server/schema');
	return { getDB: () => db, ...schema };
});

const { runImport } = await import('../../src/lib/server/import');

const FOOD_A = '10000000-0000-4000-8000-00000000000a';
const FOOD_B = '10000000-0000-4000-8000-00000000000b';
const EXISTING = '10000000-0000-4000-8000-0000000000ee';

const food = (id: string, name: string, barcode: string | null) => ({
	id,
	name,
	brand: null,
	kind: 'food' as const,
	barcode,
	servingSize: 100,
	servingUnit: 'g' as const,
	calories: 100,
	protein: 1,
	carbs: 1,
	fat: 1,
	fiber: 1
});

const entry = (id: string, foodId: string) => ({
	id,
	date: '2026-03-01',
	mealType: 'Lunch',
	amount: 1,
	foodId
});

const parsed = (data: Record<string, unknown>) => ({
	format: 'archive' as const,
	issues: [],
	data: { formatVersion: 1, exportedAt: '2026-03-01T00:00:00.000Z', ...data } as never
});

describe('planImport barcode collisions', () => {
	beforeEach(() => reset());

	test('points entries at the food the user already owns with that barcode', async () => {
		// Every query resolves to this row: the "owner" lookup makes it an owned
		// food, the barcode lookup makes it the collision target.
		setResult([{ id: EXISTING, userId: TEST_USER.id, barcode: '7610000000001' }]);

		const summary = await runImport(
			TEST_USER.id,
			parsed({
				foods: [food(FOOD_A, 'Bar', '7610000000001')],
				entries: [entry('20000000-0000-4000-8000-000000000001', FOOD_A)]
			}),
			'preview'
		);

		const sections = Object.fromEntries(summary.sections.map((s) => [s.name, s]));
		expect(sections.foods).toEqual({ name: 'foods', toImport: 0, skipped: 1 });
		expect(sections.entries).toEqual({ name: 'entries', toImport: 1, skipped: 0 });
		expect(summary.issues.map((i) => i.message)).toContain(
			'Food "Bar" reuses the existing food with barcode 7610000000001'
		);
	});

	test('keeps the first of two archive foods sharing a barcode and remaps the rest', async () => {
		setResult([]);

		const summary = await runImport(
			TEST_USER.id,
			parsed({
				foods: [food(FOOD_A, 'Bar', '7610000000001'), food(FOOD_B, 'Bar (dup)', '7610000000001')],
				entries: [
					entry('20000000-0000-4000-8000-000000000001', FOOD_A),
					entry('20000000-0000-4000-8000-000000000002', FOOD_B)
				]
			}),
			'preview'
		);

		const sections = Object.fromEntries(summary.sections.map((s) => [s.name, s]));
		expect(sections.foods).toEqual({ name: 'foods', toImport: 1, skipped: 1 });
		expect(sections.entries).toEqual({ name: 'entries', toImport: 2, skipped: 0 });
	});
});

describe('planImport recipes', () => {
	beforeEach(() => reset());

	const RECIPE_FULL = '30000000-0000-4000-8000-000000000001';
	const RECIPE_EMPTY = '30000000-0000-4000-8000-000000000002';
	const RECIPE_DANGLING = '30000000-0000-4000-8000-000000000003';
	const FOOD_GONE = '10000000-0000-4000-8000-0000000000ff';

	const recipe = (id: string, name: string) => ({ id, name, totalServings: 2 });
	const ingredient = (recipeId: string, foodId: string) => ({
		recipeId,
		foodId,
		quantity: 100,
		servingUnit: 'g' as const,
		sortOrder: 0
	});

	test('skips recipes without a usable ingredient and reports them', async () => {
		setResult([]);

		const summary = await runImport(
			TEST_USER.id,
			parsed({
				foods: [food(FOOD_A, 'Oats', null)],
				recipes: [
					recipe(RECIPE_FULL, 'Porridge'),
					recipe(RECIPE_EMPTY, 'Nothing'),
					recipe(RECIPE_DANGLING, 'Ghost')
				],
				recipeIngredients: [
					ingredient(RECIPE_FULL, FOOD_A),
					ingredient(RECIPE_DANGLING, FOOD_GONE)
				],
				entries: [
					{
						id: '20000000-0000-4000-8000-000000000001',
						date: '2026-03-01',
						mealType: 'Lunch',
						amount: 1,
						recipeId: RECIPE_EMPTY
					}
				]
			}),
			'preview'
		);

		const sections = Object.fromEntries(summary.sections.map((s) => [s.name, s]));
		expect(sections.recipes).toEqual({ name: 'recipes', toImport: 1, skipped: 2 });
		expect(sections.entries).toEqual({ name: 'entries', toImport: 0, skipped: 1 });
		const messages = summary.issues.map((i) => i.message);
		expect(messages).toContain('Recipe "Nothing" has no usable ingredients');
		expect(messages).toContain('Recipe "Ghost" has no usable ingredients');
	});
});

describe('runImport supplements', () => {
	beforeEach(() => reset());

	const SUPPLEMENT_A = '40000000-0000-4000-8000-000000000001';
	const SUPPLEMENT_B = '40000000-0000-4000-8000-000000000002';
	const SUPPLEMENT_C = '40000000-0000-4000-8000-000000000003';

	const supplementRows = async (supplements: Record<string, unknown>[]) => {
		setResult([]);
		await runImport(
			TEST_USER.id,
			parsed({ supplements: supplements.map((row) => ({ sortOrder: 0, ...row })) }),
			'commit'
		);
		return getCalls()
			.filter((call) => call.method === 'values')
			.flatMap((call) => call.args[0] as Record<string, unknown>[])
			.filter((row) => 'scheduleType' in row);
	};

	test('keeps the rule of an export and the legacy fields it maps to', async () => {
		const [row] = await supplementRows([
			{
				id: SUPPLEMENT_A,
				name: 'Zinc',
				scheduleType: 'daily',
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
				scheduleStartDate: '2026-12-07'
			}
		]);
		expect(row).toMatchObject({
			scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
			scheduleType: 'specific_days',
			scheduleDays: [1, 4],
			scheduleStartDate: '2026-12-07'
		});
	});

	test('derives the rule of an older export from its legacy fields', async () => {
		const rows = await supplementRows([
			{ id: SUPPLEMENT_B, name: 'Iron', scheduleType: 'specific_days', scheduleDays: [2, 5] },
			{ id: SUPPLEMENT_C, name: 'D3', scheduleType: 'every_other_day' }
		]);
		expect(rows[0]).toMatchObject({
			scheduleRule: 'FREQ=WEEKLY;BYDAY=TU,FR',
			scheduleType: 'specific_days',
			scheduleDays: [2, 5]
		});
		expect(rows[1]).toMatchObject({
			scheduleRule: 'FREQ=DAILY;INTERVAL=2',
			scheduleType: 'every_other_day',
			scheduleDays: null
		});
	});
});
