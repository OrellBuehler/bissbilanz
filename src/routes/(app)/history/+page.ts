import { api } from '$lib/api/client';
import { needed } from '$lib/api/load';
import { daysAgo, today } from '$lib/utils/dates';
import { activityAdjustmentOptions } from '$lib/utils/activity-goals';
import type { PageLoad } from './$types';

export const load: PageLoad = async () => {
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
};
