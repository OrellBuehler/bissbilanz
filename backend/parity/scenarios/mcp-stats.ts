import { day, diary, insert, preferences } from '../lib/diary';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

const todayIn = (t: Scenario, zone: string) =>
	new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(t.now()));

const filled = async (t: Scenario, zone: string, seed: number, days: number) => {
	const user = await t.user({ empty: true });
	await preferences(t, user, { time_zone: zone });
	const end = todayIn(t, zone);
	await diary(t, user, { seed, end, days });
	return { user, end, client: await connected(t, user) };
};

/** Ranges the guard or the database refuses, and ones at its edges. */
const RANGES = (end: string): [string, string][] => [
	[day(end, -6), end],
	[end, end],
	[end, day(end, -1)],
	[day(end, -366), end],
	[day(end, -367), end],
	['2030-01-01', '2030-01-31'],
	['2026-13-01', '2026-13-02'],
	['2026-02-30', '2026-03-02'],
	['2026-03-01', '2026-02-30'],
	['0000-01-01', '0000-01-05'],
	['0099-12-30', '0100-01-02']
];

// Scenarios with a long diary run alone: rows without an order follow the plan.
scenario(
	'mcp stats: averages, breakdowns and top foods',
	async (t) => {
		const { user, end, client } = await filled(t, 'Europe/Zurich', 31, 90);
		await insert(t, 'day_properties', [
			{ user_id: user.id, date: day(end, 1), water_ml: 0, activity_note: '', activity_calories: 0 },
			{ user_id: user.id, date: day(end, 2), activity_note: 'Wanderung 🥾', is_fasting_day: true }
		]);
		for (const name of ['get_weekly_stats', 'get_monthly_stats']) {
			await client.call(name, {});
			await client.call(name);
			await client.call(name, { startDate: day(end, -3) });
			await client.call(name, { endDate: end });
			await client.call(name, { startDate: 'x', endDate: end });
		}
		for (const [startDate, endDate] of RANGES(end)) {
			for (const name of [
				'get_weekly_stats',
				'get_monthly_stats',
				'get_daily_breakdown',
				'get_meal_breakdown'
			]) {
				await client.call(name, { startDate, endDate });
			}
		}
		await client.call('get_daily_breakdown', { startDate: day(end, -40), endDate: day(end, 3) });
		await client.call('get_daily_breakdown', { startDate: end });
		await client.call('get_meal_breakdown', {});
		for (const sort of [undefined, 'count', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'x']) {
			await client.call('get_top_foods', { sort, days: 90, limit: 100 });
		}
		for (const args of [
			{},
			{ days: 1 },
			{ limit: 1 },
			{ days: 365 },
			{ days: 0 },
			{ limit: 101 }
		]) {
			await client.call('get_top_foods', args);
		}
		await client.call('get_streaks', {});
	},
	{ serial: true }
);

scenario(
	'mcp stats: the calendar of a month',
	async (t) => {
		const { user, end, client } = await filled(t, 'Pacific/Auckland', 32, 75);
		await preferences(t, user, { activity_goal_adjustment: true });
		const months = [end, day(end, -31), day(end, -62)].map((d) => d.slice(0, 7));
		for (const month of [...months, '2026-02', '2024-02', '1999-12', '0100-02', '9999-12']) {
			await client.call('get_calendar_stats', { month });
		}
		for (const month of ['2026-00', '2026-13', '2026-1', '', '2026-01-01']) {
			await client.call('get_calendar_stats', { month });
		}
		await client.call('get_calendar_stats');
		await client.call('get_streaks');
	},
	{ serial: true }
);

scenario(
	'mcp stats: maintenance calories',
	async (t) => {
		const { user, end, client } = await filled(t, 'America/Los_Angeles', 33, 70);
		const call = (args: Record<string, unknown>) => client.call('get_maintenance_calories', args);
		await call({});
		await call({ endDate: day(end, -10) });
		await call({ startDate: day(end, -60) });
		await call({ startDate: day(end, -60), endDate: end, muscleRatio: 0 });
		for (const muscleRatio of [1, 0.35, -0.1, 1.1]) await call({ muscleRatio });
		await call({ startDate: end, endDate: end });
		await call({ startDate: end, endDate: day(end, -1) });
		await call({ startDate: day(end, -500), endDate: end });
		await call({ startDate: '2030-01-01', endDate: '2030-02-01' });
		// Dates the schema does not check.
		for (const value of [
			'',
			'abc',
			'yesterday',
			'today',
			'2026-02-30',
			'2026-3-1',
			'March 1, 2026'
		]) {
			await call({ startDate: value });
			await call({ endDate: value });
			await call({ startDate: value, endDate: value });
		}
		await call({ startDate: 'yesterday', endDate: 'tomorrow' });
		await call({ startDate: day(end, -20).replaceAll('-', ''), endDate: end });
		await t.sql(`delete from food_entries where user_id = $1`, [user.id]);
		await t.sql(`delete from day_properties where user_id = $1`, [user.id]);
		await call({});
	},
	{ serial: true }
);

scenario('mcp stats: an account without anything', async (t) => {
	const user = await t.user({ empty: true });
	const client = await connected(t, user);
	const end = todayIn(t, 'UTC');
	const range = { startDate: day(end, -6), endDate: end };
	await client.call('get_weekly_stats', {});
	await client.call('get_monthly_stats', range);
	await client.call('get_daily_breakdown', range);
	await client.call('get_meal_breakdown', range);
	await client.call('get_top_foods', {});
	await client.call('get_calendar_stats', { month: end.slice(0, 7) });
	await client.call('get_streaks', {});
	await client.call('get_maintenance_calories', {});
});
