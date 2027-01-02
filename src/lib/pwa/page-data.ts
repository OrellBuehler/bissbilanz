import { error } from '@sveltejs/kit';
import { api } from '$lib/api/client';
import { needed } from '$lib/api/load';
import { isServerDownStatus } from '$lib/stores/offline-queue';
import { activityAdjustmentOptions } from '$lib/utils/activity-goals';
import { apiFetch } from '$lib/utils/api';
import { daysAgo, shiftDate, today } from '$lib/utils/dates';
import { DEFAULT_MUSCLE_RATIO } from '$lib/utils/maintenance';
import { lastAnswer } from './last-answer';

export const historyPage = lastAnswer('history', async () => {
	const endDate = today();
	const [weekly, monthly, daily, calendar] = await Promise.all([
		needed(api.GET('/api/stats/weekly')),
		needed(api.GET('/api/stats/monthly')),
		needed(api.GET('/api/stats/daily', { params: { query: { startDate: daysAgo(7), endDate } } })),
		needed(api.GET('/api/stats/calendar', { params: { query: { month: endDate.slice(0, 7) } } }))
	]);
	return {
		weeklyStats: weekly.stats,
		monthlyStats: monthly.stats,
		chartData: daily.data,
		calendarDays: calendar.days,
		notedDates: calendar.notedDates ?? [],
		calorieGoal: daily.goals?.calorieGoal ?? null,
		activity: activityAdjustmentOptions(daily)
	};
});

export const insightsPage = lastAnswer('insights', async () => {
	const endDate = today();
	// The overview follows the page's 7/30/90-day range, so the daily rows cover
	// the longest range plus the day before it (the headline counts completed
	// days only) and the page slices them.
	const startDate = shiftDate(endDate, -90);
	const month = endDate.slice(0, 7);
	const days = (month: string) =>
		needed(api.GET('/api/stats/calendar', { params: { query: { month } } })).then(
			(calendar) => calendar.days
		);
	const [dailyStatus, calendarDays, daysBefore, meals, foods, weight, streaks] = await Promise.all([
		needed(api.GET('/api/stats/daily', { params: { query: { startDate, endDate } } })),
		days(month),
		// The streak's 28 days reach back into the month before.
		days(shiftDate(`${month}-01`, -1).slice(0, 7)),
		// The page's default range is 30 days; other ranges are fetched later.
		needed(
			api.GET('/api/stats/meal-breakdown', {
				params: { query: { startDate: daysAgo(30), endDate } }
			})
		),
		needed(api.GET('/api/stats/top-foods', { params: { query: { days: 30, limit: 10 } } })),
		needed(api.GET('/api/weight', { params: { query: { from: daysAgo(30), to: endDate } } })),
		needed(api.GET('/api/stats/streaks'))
	]);
	return {
		endDate,
		dailyStatus,
		calendarDays,
		streakDays: { ...daysBefore, ...calendarDays },
		mealBreakdown: meals.data,
		topFoods: foods.data,
		initialChartData: 'data' in weight ? weight.data : [],
		streaks
	};
});

export const weightPage = lastAnswer('weight', async () => {
	const weight = await needed(
		api.GET('/api/weight', { params: { query: { from: daysAgo(30), to: today() } } })
	);
	return { initialChartData: 'data' in weight ? weight.data : [] };
});

export const settingsPage = lastAnswer('settings', async () => {
	// A server without MCP has no such address.
	const { status } = await apiFetch('/api/mcp/status');
	if (isServerDownStatus(status)) error(status, 'Failed to load');
	return { mcpEnabled: status !== 404 };
});

type Period = { startDate: string; endDate: string; muscleRatio: number };

async function askMaintenance(query: Period) {
	const {
		data,
		error: refused,
		response
	} = await api.GET('/api/maintenance', { params: { query } });
	if (isServerDownStatus(response.status)) error(response.status, 'Failed to load');
	return refused ? { error: refused.error } : data;
}

/** What the calculator opens with: the last four weeks. */
const usualPeriod = (): Period => ({
	startDate: shiftDate(today(), -27),
	endDate: today(),
	muscleRatio: DEFAULT_MUSCLE_RATIO
});

const maintenancePage = lastAnswer('maintenance', () => askMaintenance(usualPeriod()));

export function maintenance(period: Period) {
	const usual = usualPeriod();
	const isUsual =
		period.startDate === usual.startDate &&
		period.endDate === usual.endDate &&
		period.muscleRatio === usual.muscleRatio;
	return isUsual ? maintenancePage.load() : askMaintenance(period);
}

export const pagesWithData = [historyPage, insightsPage, weightPage, settingsPage, maintenancePage];
