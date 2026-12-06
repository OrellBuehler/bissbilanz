import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	listEntriesByDate: vi.fn(),
	getGoals: vi.fn(),
	getDayProperties: vi.fn(),
	getPreferences: vi.fn(),
	getUserTimeZone: vi.fn(),
	getLatestWeight: vi.fn()
}));

vi.mock('$lib/server/entries', () => ({ listEntriesByDate: mocks.listEntriesByDate }));
vi.mock('$lib/server/goals', () => ({ getGoals: mocks.getGoals }));
vi.mock('$lib/server/day-properties', () => ({ getDayProperties: mocks.getDayProperties }));
vi.mock('$lib/server/preferences', () => ({
	getPreferences: mocks.getPreferences,
	getUserTimeZone: mocks.getUserTimeZone
}));
vi.mock('$lib/server/weight', () => ({ getLatestWeight: mocks.getLatestWeight }));

const { getWidgetSummary } = await import('../../src/lib/server/widgets/summary');

const entry = (mealType: string, calories: number, servings = 1) => ({
	mealType,
	servings,
	calories,
	protein: 10,
	carbs: 20,
	fat: 5,
	fiber: 2
});

const GOALS = {
	id: 'goals-1',
	userId: 'user-1',
	calorieGoal: 2000,
	proteinGoal: 150,
	carbGoal: 250,
	fatGoal: 70,
	fiberGoal: 30,
	updatedAt: new Date()
};

describe('getWidgetSummary', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.listEntriesByDate.mockResolvedValue({
			items: [entry('Breakfast', 300), entry('Lunch', 500, 2), entry('Breakfast', 100)],
			total: 3
		});
		mocks.getGoals.mockResolvedValue(GOALS);
		mocks.getDayProperties.mockResolvedValue(null);
		mocks.getPreferences.mockResolvedValue({
			activityGoalAdjustment: false,
			activityCreditPercent: 100
		});
		mocks.getLatestWeight.mockResolvedValue({ weightKg: 78.4, entryDate: '2026-12-05' });
		mocks.getUserTimeZone.mockResolvedValue('Europe/Zurich');
	});

	test('sums the whole day, per meal, against the goals', async () => {
		const summary = await getWidgetSummary('user-1', '2026-12-06');
		expect(summary).toEqual({
			date: '2026-12-06',
			totals: { calories: 1400, protein: 40, carbs: 80, fat: 20, fiber: 8 },
			goals: { calorieGoal: 2000, proteinGoal: 150, carbGoal: 250, fatGoal: 70, fiberGoal: 30 },
			meals: [
				{ mealType: 'Breakfast', calories: 400 },
				{ mealType: 'Lunch', calories: 1000 }
			],
			latestWeight: { weightKg: 78.4, entryDate: '2026-12-05' }
		});
		expect(mocks.listEntriesByDate).toHaveBeenCalledWith('user-1', '2026-12-06', { limit: 1000 });
		expect(mocks.getUserTimeZone).not.toHaveBeenCalled();
	});

	test('raises the goals by the activity credit when the user opted in', async () => {
		mocks.getDayProperties.mockResolvedValue({ activityCalories: 300 });
		mocks.getPreferences.mockResolvedValue({
			activityGoalAdjustment: true,
			activityCreditPercent: 50
		});
		const summary = await getWidgetSummary('user-1', '2026-12-06');
		expect(summary.goals?.calorieGoal).toBe(2150);
	});

	test("uses the user's own today and copes with no goals or weight", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-06T23:30:00Z'));
		mocks.getGoals.mockResolvedValue(null);
		mocks.getLatestWeight.mockResolvedValue(null);
		mocks.listEntriesByDate.mockResolvedValue({ items: [], total: 0 });
		try {
			const summary = await getWidgetSummary('user-1');
			expect(summary).toEqual({
				date: '2026-12-07',
				totals: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
				goals: null,
				meals: [],
				latestWeight: null
			});
		} finally {
			vi.useRealTimers();
		}
	});
});
