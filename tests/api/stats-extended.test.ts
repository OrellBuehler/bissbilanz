import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { TEST_USER, TEST_GOALS, TEST_FOOD } from '../helpers/fixtures';
import { expectResponseContract } from '../helpers/contract';

let mockCalendarResult: any = null;
let mockDailyBreakdownResult: any = null;
let mockMealBreakdownResult: any = null;
let mockTopFoodsResult: any = null;
let mockStreaksResult: any = null;
let mockGoalsResult: any = null;
let mockDayPropertiesRangeResult: any[] = [];
let mockPreferencesResult: any = null;
let mockEntriesRangeResult: any[] = [];

// A null mockCalendarResult runs the real getCalendarStats on the mocked rows below.
vi.mock('$lib/server/stats', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/stats')>();
	return {
		getCalendarStats: async (...args: Parameters<typeof actual.getCalendarStats>) =>
			mockCalendarResult ?? actual.getCalendarStats(...args),
		getDailyBreakdown: async () => mockDailyBreakdownResult,
		getMealBreakdown: async () => mockMealBreakdownResult,
		getTopFoods: async () => mockTopFoodsResult,
		getStreaks: async () => mockStreaksResult,
		getWeeklyStats: async () => null,
		getMonthlyStats: async () => null
	};
});

vi.mock('$lib/server/entries', () => ({
	listEntriesByDateRange: async () => mockEntriesRangeResult
}));

vi.mock('$lib/server/fasting', () => ({
	listFastingSessions: async () => []
}));

vi.mock('$lib/server/goals', () => ({
	getGoals: async () => mockGoalsResult,
	upsertGoals: async () => ({ success: false, error: new Error('not implemented') }),
	toGoalsUpsert: () => ({})
}));

vi.mock('$lib/server/day-properties', () => ({
	getDayPropertiesRange: async () => mockDayPropertiesRangeResult,
	getFastingDays: async () => new Set<string>(),
	getNotedDays: async () => []
}));

vi.mock('$lib/server/preferences', () => ({
	getPreferences: async () => mockPreferencesResult,
	getUserTimeZone: async () => 'UTC',
	DEFAULT_PREFERENCES: { activityGoalAdjustment: false, activityCreditPercent: 100 }
}));

const calendarModule = await import('../../src/routes/api/stats/calendar/+server');
const dailyModule = await import('../../src/routes/api/stats/daily/+server');
const mealBreakdownModule = await import('../../src/routes/api/stats/meal-breakdown/+server');
const topFoodsModule = await import('../../src/routes/api/stats/top-foods/+server');
const streaksModule = await import('../../src/routes/api/stats/streaks/+server');

describe('api/stats - extended endpoints', () => {
	beforeEach(() => {
		mockCalendarResult = null;
		mockDailyBreakdownResult = null;
		mockMealBreakdownResult = null;
		mockTopFoodsResult = null;
		mockStreaksResult = null;
		mockGoalsResult = null;
		mockDayPropertiesRangeResult = [];
		mockPreferencesResult = null;
		mockEntriesRangeResult = [];
	});

	describe('GET /api/stats/calendar', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({
				user: null,
				searchParams: { month: '2026-02' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			const data = await response.json();
			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns calendar stats for valid month', async () => {
			// Realistic shape: getCalendarStats() returns { days: Record<date, CalendarDay>, notedDates }
			// (see src/lib/server/stats.ts), not an array of day objects.
			mockCalendarResult = {
				days: { '2026-02-01': { calories: 2000, hasEntries: true } },
				notedDates: []
			};
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { month: '2026-02' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			const data = await response.json();
			expect(response.status).toBe(200);
		});

		test("returns a day's activity calories for the adjusted goal", async () => {
			const entry = { servings: 1, calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
			mockEntriesRangeResult = [
				{ ...entry, date: '2026-02-01', calories: 2350 },
				{ ...entry, date: '2026-02-02', calories: 1900 }
			];
			mockDayPropertiesRangeResult = [
				{ date: '2026-02-01', activityCalories: 400 },
				{ date: '2026-02-02', activityCalories: null },
				{ date: '2026-02-03', activityCalories: 250 }
			];
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { month: '2026-02' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.days['2026-02-01']).toEqual({
				calories: 2350,
				hasEntries: true,
				activityCalories: 400
			});
			expect(data.days['2026-02-02'].activityCalories).toBeUndefined();
			expect(data.days['2026-02-03']).toBeUndefined();
		});

		test('returns 400 when month parameter missing', async () => {
			const event = createMockEvent({ user: TEST_USER });
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			const data = await response.json();
			expect(response.status).toBe(400);
			expect(data.error).toContain('month');
		});

		test('returns 400 for invalid month format', async () => {
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { month: '2026-2' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			expect(response.status).toBe(400);
		});

		test('returns 400 for invalid month value', async () => {
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { month: '2026-13' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			expect(response.status).toBe(400);
		});

		test('returns 400 for month 00', async () => {
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { month: '2026-00' }
			});
			const response = await calendarModule.GET(event);
			await expectResponseContract('GET', '/api/stats/calendar', response);
			expect(response.status).toBe(400);
		});
	});

	describe('GET /api/stats/daily', () => {
		test.each([
			['0001-01-01', '9999-12-31'],
			['2026-02-10', '2026-02-01'],
			['2026-02-30', '2026-03-01']
		])('rejects unsafe range %s to %s', async (startDate, endDate) => {
			const response = await dailyModule.GET(
				createMockEvent({ user: TEST_USER, searchParams: { startDate, endDate } })
			);
			await expectResponseContract('GET', '/api/stats/daily', response);
			expect(response.status).toBe(400);
		});
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({
				user: null,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			const data = await response.json();
			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns daily breakdown with goals', async () => {
			// Realistic shape: getDailyBreakdown() always returns full MacroTotals
			// per day (calories/protein/carbs/fat/fiber), not just calories.
			mockDailyBreakdownResult = [
				{ date: '2026-02-01', calories: 2000, protein: 150, carbs: 200, fat: 65, fiber: 25 }
			];
			mockGoalsResult = TEST_GOALS;
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.data).toBeDefined();
			expect(data.goals).toBeDefined();
			expect(data.goals.calorieGoal).toBe(2000);
		});

		test('returns null goals when user has none', async () => {
			mockDailyBreakdownResult = [];
			mockGoalsResult = null;
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.goals).toBeNull();
		});

		test('returns 400 when startDate missing', async () => {
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			expect(response.status).toBe(400);
		});

		test('returns 400 when endDate missing', async () => {
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			expect(response.status).toBe(400);
		});

		test('returns 400 when both dates missing', async () => {
			const event = createMockEvent({ user: TEST_USER });
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			expect(response.status).toBe(400);
		});

		test('merges per-day activityCalories and reports adjustment preferences', async () => {
			mockDailyBreakdownResult = [
				{ date: '2026-02-01', calories: 2000, protein: 150, carbs: 200, fat: 65, fiber: 25 },
				{ date: '2026-02-02', calories: 1800, protein: 140, carbs: 180, fat: 55, fiber: 20 }
			];
			mockGoalsResult = TEST_GOALS;
			mockDayPropertiesRangeResult = [{ date: '2026-02-01', activityCalories: 400 }];
			mockPreferencesResult = { activityGoalAdjustment: true, activityCreditPercent: 75 };
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.data[0].activityCalories).toBe(400);
			expect(data.data[1].activityCalories).toBeNull();
			expect(data.activityGoalAdjustment).toBe(true);
			expect(data.activityCreditPercent).toBe(75);
		});

		test('defaults adjustment preferences when the user has none saved', async () => {
			mockDailyBreakdownResult = [];
			mockGoalsResult = null;
			mockPreferencesResult = null;
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-07' }
			});
			const response = await dailyModule.GET(event);
			await expectResponseContract('GET', '/api/stats/daily', response);
			const data = await response.json();
			expect(data.activityGoalAdjustment).toBe(false);
			expect(data.activityCreditPercent).toBe(100);
		});
	});

	describe('GET /api/stats/meal-breakdown', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({
				user: null,
				searchParams: { date: '2026-02-10' }
			});
			const response = await mealBreakdownModule.GET(event);
			await expectResponseContract('GET', '/api/stats/meal-breakdown', response);
			const data = await response.json();
			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns meal breakdown for single date', async () => {
			// Realistic shape: getMealBreakdown() always returns full MacroTotals
			// per meal (calories/protein/carbs/fat/fiber), not just calories.
			mockMealBreakdownResult = [
				{ mealType: 'breakfast', calories: 500, protein: 30, carbs: 60, fat: 15, fiber: 8 }
			];
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { date: '2026-02-10' }
			});
			const response = await mealBreakdownModule.GET(event);
			await expectResponseContract('GET', '/api/stats/meal-breakdown', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.data).toBeDefined();
		});

		test('returns meal breakdown for date range', async () => {
			mockMealBreakdownResult = [];
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { startDate: '2026-02-01', endDate: '2026-02-10' }
			});
			const response = await mealBreakdownModule.GET(event);
			await expectResponseContract('GET', '/api/stats/meal-breakdown', response);
			const data = await response.json();
			expect(response.status).toBe(200);
		});

		test('returns 400 when no date parameters', async () => {
			const event = createMockEvent({ user: TEST_USER });
			const response = await mealBreakdownModule.GET(event);
			await expectResponseContract('GET', '/api/stats/meal-breakdown', response);
			const data = await response.json();
			expect(response.status).toBe(400);
			expect(data.error).toContain('date');
		});
	});

	describe('GET /api/stats/top-foods', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({ user: null });
			const response = await topFoodsModule.GET(event);
			await expectResponseContract('GET', '/api/stats/top-foods', response);
			const data = await response.json();
			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns top foods with default params', async () => {
			// Realistic shape: getTopFoods() always returns foodId/recipeId/foodName
			// plus full MacroTotals, not just name/count.
			mockTopFoodsResult = [
				{
					foodId: TEST_FOOD.id,
					recipeId: null,
					foodName: 'Oats',
					count: 15,
					calories: 389,
					protein: 13.2,
					carbs: 66.3,
					fat: 6.9,
					fiber: 10.6
				}
			];
			const event = createMockEvent({ user: TEST_USER });
			const response = await topFoodsModule.GET(event);
			await expectResponseContract('GET', '/api/stats/top-foods', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.data).toBeDefined();
		});

		test('accepts custom days and limit params', async () => {
			mockTopFoodsResult = [];
			const event = createMockEvent({
				user: TEST_USER,
				searchParams: { days: '30', limit: '5' }
			});
			const response = await topFoodsModule.GET(event);
			await expectResponseContract('GET', '/api/stats/top-foods', response);
			expect(response.status).toBe(200);
		});
	});

	describe('GET /api/stats/streaks', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({ user: null });
			const response = await streaksModule.GET(event);
			await expectResponseContract('GET', '/api/stats/streaks', response);
			const data = await response.json();
			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns streak data', async () => {
			mockStreaksResult = { currentStreak: 5, longestStreak: 14 };
			const event = createMockEvent({ user: TEST_USER });
			const response = await streaksModule.GET(event);
			await expectResponseContract('GET', '/api/stats/streaks', response);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.currentStreak).toBe(5);
			expect(data.longestStreak).toBe(14);
		});
	});
});
