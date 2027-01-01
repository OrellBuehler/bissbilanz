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
		for (const uri of ['stats://weekly', 'stats://monthly', 'streaks://current']) {
			await client.read(uri);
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
			{ days: 1 },
			{ limit: 1, sort: 'calories' },
			{ days: 365, limit: 100 },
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

const ZONES = [
	'Europe/Zurich',
	'Pacific/Kiritimati',
	'Pacific/Pago_Pago',
	'Australia/Lord_Howe',
	'America/Santiago'
];

/** A moment before the clocks go forward, and one that is already next year in Zurich. */
const NOWS: [string, string][] = [
	['spring', '2026-03-29T00:59:59.999Z'],
	['newyear', '2026-12-31T23:00:00.000Z']
];

/** One entry, one weight and a supplement on each of a few days around today. */
const sparse = async (t: Scenario, user: User, today: string, offsets: number[]) => {
	const food = t.id(`${user.id}:food`);
	const pill = t.id(`${user.id}:pill`);
	await insert(t, 'foods', [
		{
			id: food,
			user_id: user.id,
			name: 'Brot',
			serving_size: 100,
			serving_unit: 'g',
			calories: 250,
			protein: 9,
			carbs: 45,
			fat: 3,
			fiber: 6,
			iron: 2,
			sodium: 500
		}
	]);
	await insert(t, 'foods', [
		{
			id: pill,
			user_id: user.id,
			name: 'Pille',
			kind: 'supplement',
			serving_size: 1,
			serving_unit: 'g',
			calories: 0,
			protein: 0,
			carbs: 0,
			fat: 0,
			fiber: 0,
			vitamin_d: 20,
			iron: 30
		}
	]);
	await insert(
		t,
		'food_entries',
		offsets.flatMap((offset, i) => [
			{
				id: t.id(`${user.id}:entry-${i}`),
				user_id: user.id,
				date: day(today, offset),
				meal_type: 'Lunch',
				food_id: food,
				servings: i + 1,
				eaten_at: `${day(today, offset)}T16:30:00Z`
			},
			{
				id: t.id(`${user.id}:taken-${i}`),
				user_id: user.id,
				date: day(today, offset),
				meal_type: 'Breakfast',
				food_id: pill,
				servings: 1,
				eaten_at: `${day(today, offset)}T05:00:00Z`
			}
		])
	);
	await insert(
		t,
		'weight_entries',
		offsets.map((offset, i) => ({
			id: t.id(`${user.id}:weight-${i}`),
			user_id: user.id,
			entry_date: day(today, offset),
			weight_kg: 80 - i / 7,
			logged_at: `${day(today, offset)}T06:00:00Z`
		}))
	);
};

const everyToday = async (client: ReturnType<typeof mcp>) => {
	for (const name of [
		'get_weekly_stats',
		'get_monthly_stats',
		'get_top_foods',
		'get_streaks',
		'get_maintenance_calories',
		'get_nutrient_gaps',
		'get_eating_patterns',
		'get_meal_plan_context',
		'get_daily_status'
	]) {
		await client.call(name, {});
	}
	await client.call('get_top_foods', { days: 1 });
	await client.call('find_nutrient_sources', { nutrients: ['iron', 'vitaminD'] });
};

for (const [label, now] of NOWS) {
	scenario(
		`mcp stats: today at the turn of ${label}`,
		async (t) => {
			const utc = now.slice(0, 10);
			for (const zone of ZONES) {
				const user = await t.user({ empty: true });
				await preferences(t, user, { time_zone: zone });
				await sparse(t, user, utc, [-30, -29, -7, -6, -2, -1, 0, 1, 2]);
				await everyToday(await connected(t, user));
			}
		},
		{ serial: true, profile: { name: `mcp stats ${label}`, now } }
	);
}

scenario('mcp stats: one entry, and days far from today', async (t) => {
	const today = new Date(t.now()).toISOString().slice(0, 10);
	for (const offsets of [[0], [-1], [-2], [1], [-730], [-731], [-732, -731, -730, -729], [400]]) {
		const user = await t.user({ empty: true });
		await sparse(t, user, today, offsets);
		const client = await connected(t, user);
		await client.call('get_streaks', {});
		await client.call('get_maintenance_calories', {});
		await client.call('get_nutrient_gaps', { minCoverage: 0 });
		await client.call('get_eating_patterns', {});
		await client.call('get_calendar_stats', { month: day(today, offsets[0]).slice(0, 7) });
	}
});

scenario('mcp stats: days the calendar does not have', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const odd = ['2026-02-29', '2026-02-31', '2026-04-31', '2026-00-10', '2026-01-00', '9999-99-99'];
	for (const value of odd) {
		for (const name of [
			'get_daily_breakdown',
			'get_meal_breakdown',
			'get_food_diversity',
			'get_sleep_food_correlation',
			'get_weight_food_series',
			'get_daily_nutrients',
			'get_weekly_stats'
		]) {
			await client.call(name, { startDate: value, endDate: '2026-05-03' });
			await client.call(name, { startDate: '2020-01-01', endDate: value });
		}
		await client.call('get_nutrient_gaps', { endDate: value });
		await client.call('get_nutrient_gaps', { startDate: value });
		await client.call('get_eating_patterns', { endDate: value });
		await client.call('get_maintenance_calories', { endDate: value });
	}
	for (const month of [
		'0000-05',
		'0001-01',
		'0001-05',
		'0012-12',
		'0013-02',
		'0050-02',
		'0099-12',
		'0100-01',
		'9999-01'
	]) {
		await client.call('get_calendar_stats', { month });
	}
});
