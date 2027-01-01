import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import { TEST_USER } from '../helpers/fixtures';

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));

const { planMeals } = await import('$lib/server/meal-plan');

const meal = (quickName: string, extra: object = {}) => ({
	date: '2026-12-29',
	mealType: 'Dinner',
	quickName,
	...extra
});
const COOK = '11111111-1111-4111-8111-111111111111';

beforeEach(() => reset());

describe('planMeals', () => {
	test('writes the meals with ascending ids of its own, so lists keep their order', async () => {
		const names = ['Suppe', 'Salat', 'Fondue', 'Brot'];
		queueResults([...names.flatMap(() => [[], [{ id: 'x' }]]), []]);
		const result = await planMeals(
			TEST_USER.id,
			names.map((name) => meal(name, { id: COOK }))
		);
		expect(result.success).toBe(true);

		const rows = getCalls()
			.filter((call) => call.method === 'values')
			.map((call) => call.args[0] as { id: string; quickName: string });
		expect(rows.map((row) => row.quickName)).toEqual(names);
		const ids = rows.map((row) => row.id);
		expect(ids).toEqual([...new Set(ids)].sort());
		expect(ids).not.toContain(COOK);
	});

	test('names the meal whose leftovers come from nowhere', async () => {
		queueResults([[], [{ id: 'x' }], []]);
		const result = await planMeals(TEST_USER.id, [
			meal('Suppe'),
			meal('Suppe', { leftoverOfId: COOK })
		]);
		expect(result).toMatchObject({
			success: false,
			error: { status: 404, message: 'meals[1]: Planned meal of leftoverOfId not found' }
		});
	});
});
