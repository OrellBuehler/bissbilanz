import { api } from '$lib/api/client';
import { needed } from '$lib/api/load';
import { daysAgo, shiftDate, today } from '$lib/utils/dates';
import type { PageLoad } from './$types';

export const load: PageLoad = async () => {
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
};
