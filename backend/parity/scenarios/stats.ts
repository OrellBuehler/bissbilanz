import { day, diary, insert, preferences } from '../lib/diary';
import { scenario, type Answer, type Scenario } from '../lib/scenario';

const todayIn = (t: Scenario, zone: string) =>
	new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(t.now()));

/** The calendar has no order in SQL, so its keys are compared without theirs. */
const sorted = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map(sorted)
		: value && typeof value === 'object'
			? Object.fromEntries(
					Object.entries(value)
						.sort(([a], [b]) => (a < b ? -1 : 1))
						.map(([k, v]) => [k, sorted(v)])
				)
			: value;
export const unorderedKeys = (ts: Answer, go: Answer) => {
	const [a, b] = [ts.json, go.json].map((json) =>
		JSON.stringify(sorted({ ...json, notedDates: [...(json?.notedDates ?? [])].sort() }))
	);
	return a === b
		? []
		: [`calendar differs\n    ts: ${a.slice(0, 900)}\n    go: ${b.slice(0, 900)}`];
};

// Scenarios with a long diary run alone: rows without an order follow the plan, and
// with it the statistics other scenarios would change in the meantime.
const ROUTES = ['weekly', 'monthly', 'streaks'];

scenario(
	'averages, streaks and top foods over months',
	async (t) => {
		const user = await t.user({ empty: true });
		const zone = 'Europe/Zurich';
		await preferences(t, user, { time_zone: zone });
		const end = todayIn(t, zone);
		await diary(t, user, { seed: 11, end: day(end, 2), days: 120 });
		for (const route of ROUTES) await t.req(user, 'GET', `/api/stats/${route}`);
		for (const sort of ['count', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'x', '']) {
			await t.req(user, 'GET', '/api/stats/top-foods', { query: { sort, days: 90, limit: 50 } });
		}
		for (const [days, limit] of [
			['', ''],
			['abc', '0'],
			['0', '-4'],
			['1000', '999'],
			['3.9', '2x'],
			[' 14', '1e3'],
			['99999999999999999999999', 'Infinity']
		]) {
			await t.req(user, 'GET', '/api/stats/top-foods', { query: { days, limit } });
		}
		await t.req(user, 'GET', '/api/stats/top-foods', { as: 'session' });
	},
	{ serial: true }
);

scenario(
	'a diary of another seed, without today, in a zone far ahead',
	async (t) => {
		const user = await t.user({ empty: true });
		const zone = 'Pacific/Kiritimati';
		await preferences(t, user, { time_zone: zone });
		await diary(t, user, { seed: 12, end: day(todayIn(t, zone), -1), days: 45, gaps: 0.02 });
		for (const route of ROUTES) await t.req(user, 'GET', `/api/stats/${route}`);
	},
	{ serial: true }
);

scenario('nobody and nothing', async (t) => {
	const empty = await t.user({ empty: true });
	const seeded = await t.user();
	for (const who of [empty, seeded]) {
		for (const route of [...ROUTES, 'top-foods']) await t.req(who, 'GET', `/api/stats/${route}`);
		await t.req(who, 'GET', '/api/stats/calendar', {
			query: { month: '2026-02' },
			compare: unorderedKeys
		});
		const range = { startDate: '2026-02-01', endDate: '2026-03-31' };
		await t.req(who, 'GET', '/api/stats/daily', { query: range });
		await t.req(who, 'GET', '/api/stats/meal-breakdown', { query: range });
	}
	for (const route of [...ROUTES, 'top-foods', 'calendar', 'daily', 'meal-breakdown']) {
		await t.req(null, 'GET', `/api/stats/${route}`, { status: 401 });
	}
});

scenario('streaks around today', async (t) => {
	const zone = 'America/Los_Angeles';
	const today = todayIn(t, zone);
	for (const shifts of [
		[0, -1, -2, -5, -6, -7, -8],
		[-1, -2, -3],
		[-2, -3],
		[1, 0, -1],
		[2, -1],
		[0],
		[-731, -732],
		[-730, -729]
	]) {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: zone });
		await insert(
			t,
			'food_entries',
			shifts.map((n, i) => ({
				id: t.id(`${user.id}-${i}`),
				user_id: user.id,
				date: day(today, n),
				meal_type: 'Lunch',
				servings: 1,
				quick_calories: 100,
				eaten_at: `${day(today, n)}T12:00:00Z`
			}))
		);
		await t.req(user, 'GET', '/api/stats/streaks');
		await t.req(user, 'GET', '/api/stats/weekly');
	}
});

scenario('fasting days without food', async (t) => {
	const user = await t.user({ empty: true });
	const today = todayIn(t, 'UTC');
	await insert(t, 'day_properties', [
		{ user_id: user.id, date: today, is_fasting_day: true },
		{ user_id: user.id, date: day(today, -3), is_fasting_day: true },
		{ user_id: user.id, date: day(today, -20), is_fasting_day: true }
	]);
	await t.req(user, 'GET', '/api/stats/weekly');
	await insert(t, 'food_entries', [
		{
			id: t.id('one'),
			user_id: user.id,
			date: today,
			meal_type: 'Lunch',
			servings: 3,
			quick_calories: 1001,
			quick_protein: 10.05,
			eaten_at: `${today}T12:00:00Z`
		}
	]);
	await t.req(user, 'GET', '/api/stats/weekly');
	await t.req(user, 'GET', '/api/stats/monthly');
});

scenario(
	'calendar months, daily and meals',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, {
			time_zone: 'Europe/Zurich',
			activity_goal_adjustment: true,
			activity_credit_percent: 80
		});
		await diary(t, user, { seed: 13, end: '2026-04-10', days: 200 });
		await t.sql(
			`insert into user_goals (user_id, calorie_goal, protein_goal, carb_goal, fat_goal, fiber_goal, sodium_goal) values ($1, 2100.5, 140, 220, 70, 30, 1500)`,
			[user.id]
		);
		// A fast across the end of summer time and one that reaches into a month from before.
		await insert(t, 'fasting_sessions', [
			{
				id: t.id('dst'),
				user_id: user.id,
				started_at: '2025-10-25T22:30:00Z',
				ended_at: '2025-10-26T23:30:00Z',
				target_hours: 24
			},
			{
				id: t.id('into'),
				user_id: user.id,
				started_at: '2025-11-28T20:00:00Z',
				ended_at: '2025-12-02T11:00:00Z',
				target_hours: 48
			},
			{
				id: t.id('after'),
				user_id: user.id,
				started_at: '2026-06-30T22:30:00Z',
				ended_at: '2026-07-01T15:00:00Z',
				target_hours: 16
			}
		]);
		for (const month of [
			'2025-10',
			'2025-11',
			'2025-12',
			'2026-01',
			'2026-02',
			'2026-03',
			'2026-06',
			'2026-07',
			'2024-02',
			'1999-12',
			'9999-01'
		]) {
			await t.req(user, 'GET', '/api/stats/calendar', { query: { month }, compare: unorderedKeys });
		}
		const range = { startDate: '2025-12-28', endDate: '2026-04-05' };
		await t.req(user, 'GET', '/api/stats/daily', { query: range });
		await t.req(user, 'GET', '/api/stats/daily', {
			query: { startDate: '2026-03-28', endDate: '2026-03-31' }
		});
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: range });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: { date: '2026-03-29' } });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', {
			query: { date: '2026-03-29', startDate: 'x' }
		});
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: { date: '', ...range } });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', {
			query: { startDate: '2026-04-05', endDate: '2025-12-28' }
		});
	},
	{ serial: true }
);

scenario(
	'meal types with odd names',
	async (t) => {
		const user = await t.user({ empty: true });
		await diary(t, user, {
			seed: 14,
			end: '2026-03-10',
			days: 6,
			gaps: 0,
			entries: [8, 8],
			mealTypes: [
				'Snacks',
				'b',
				'B',
				'ä',
				'a',
				'10',
				'2',
				'constructor',
				'__proto__',
				'toString',
				'Å',
				'Å',
				'Dinner'
			]
		});
		const range = { startDate: '2026-03-01', endDate: '2026-03-31' };
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: range });
	},
	{ serial: true }
);

scenario(
	'refused parameters',
	async (t) => {
		const user = await t.user();
		for (const month of [
			'',
			'2026',
			'2026-1',
			'2026-13',
			'2026-00',
			'0000-01',
			'0000-00',
			'abcd-ef',
			'2026-02-01',
			' 2026-02',
			'2026-02\n'
		]) {
			await t.req(user, 'GET', '/api/stats/calendar', { query: { month } });
		}
		await t.req(user, 'GET', '/api/stats/calendar');
		for (const query of [
			{},
			{ startDate: '2026-01-01' },
			{ startDate: '2026-02-01', endDate: '2026-01-01' },
			{ startDate: '2025-01-01', endDate: '2026-01-02' },
			{ startDate: '2025-01-01', endDate: '2026-01-03' },
			{ startDate: '2026-02-30', endDate: '2026-03-01' },
			{ startDate: '2026-1-1', endDate: '2026-01-02' }
		]) {
			await t.req(user, 'GET', '/api/stats/daily', { query });
		}
		await t.req(user, 'GET', '/api/stats/meal-breakdown');
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: { startDate: '2026-02-01' } });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: { date: 'heute' } });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', {
			query: { startDate: '2026-02-01', endDate: 'x' }
		});
		await t.req(user, 'GET', '/api/stats/meal-breakdown', {
			query: { startDate: 'x', endDate: '2026-02-01' }
		});
		await t.req(user, 'GET', '/api/stats/meal-breakdown', {
			query: { date: '2026-02-30' },
			status: 500
		});
		await t.req(user, 'POST', '/api/stats/weekly', { body: {}, status: 405 });
	},
	{ refusals: true }
);

const quick = (t: Scenario, user: User, rows: Record<string, unknown>[]) =>
	insert(
		t,
		'food_entries',
		rows.map((row, i) => ({
			id: t.id(`${user.id}-q-${i}`),
			user_id: user.id,
			meal_type: 'Lunch',
			servings: 1,
			eaten_at: `${row.date}T12:00:00Z`,
			...row
		}))
	);

scenario(
	'the day around midnight before summer time',
	async (t) => {
		for (const zone of ['Europe/Zurich', 'UTC', 'America/Havana', 'Asia/Beirut']) {
			const user = await t.user({ empty: true });
			await preferences(t, user, { time_zone: zone });
			await quick(
				t,
				user,
				[-30, -29, -7, -6, -1, 0, 1, 2].map((n) => ({
					date: day('2026-03-28', n),
					quick_calories: 100 + n
				}))
			);
			for (const route of [...ROUTES, 'top-foods']) {
				await t.req(user, 'GET', `/api/stats/${route}`);
			}
			await t.req(user, 'GET', '/api/analytics/nutrient-gaps');
		}
	},
	{ profile: { name: 'stats spring forward', now: '2026-03-28T23:30:00Z' } }
);

scenario('names that meet in the top foods, days with only properties', async (t) => {
	const user = await t.user({ empty: true });
	const date = todayIn(t, 'UTC');
	await quick(t, user, [
		{ date, quick_calories: 10 },
		{ date, quick_name: 'unknown', quick_calories: 20 },
		{ date, quick_name: '', quick_calories: 30 },
		{ date, quick_name: '  ', quick_calories: 'NaN', quick_protein: '-0' }
	]);
	await insert(t, 'day_properties', [
		{ user_id: user.id, date: day(date, -1), activity_calories: 500 },
		{ user_id: user.id, date: day(date, -2), activity_calories: 0, is_fasting_day: true },
		{ user_id: user.id, date, activity_calories: 300, notes: '\n' }
	]);
	const query = { startDate: day(date, -3), endDate: date };
	for (const route of ['daily', 'meal-breakdown']) {
		await t.req(user, 'GET', `/api/stats/${route}`, { query });
	}
	for (const route of ROUTES) await t.req(user, 'GET', `/api/stats/${route}`);
	// The nameless entry and the one named "unknown" are one group, named after whichever
	// row the database reads first, and groups of equal count keep that order too.
	await t.req(user, 'GET', '/api/stats/top-foods', {
		compare: (ts, go) => {
			const [a, b] = [ts, go].map((answer) =>
				JSON.stringify(
					answer.json.data
						.map((food: unknown) => JSON.stringify(food).replace('"Unknown"', '"unknown"'))
						.sort()
				)
			);
			return a === b ? [] : [`differs\n    ts: ${a}\n    go: ${b}`];
		}
	});
	await t.req(user, 'GET', '/api/stats/calendar', {
		query: { month: date.slice(0, 7) },
		compare: unorderedKeys
	});
});

scenario('a stored zone nobody knows', async (t) => {
	const user = await t.user({ empty: true });
	await preferences(t, user, { time_zone: 'Mars/Base' });
	for (const route of [...ROUTES, 'top-foods']) {
		await t.req(user, 'GET', `/api/stats/${route}`, { status: 500 });
	}
	await t.req(user, 'GET', '/api/recaps', { status: 500 });
	await t.req(user, 'GET', '/api/analytics/nutrient-gaps', { status: 500 });
	await t.req(user, 'GET', '/api/stats/calendar', { query: { month: '2026-02' } });
});

scenario('the ends of the calendar', async (t) => {
	const user = await t.user({ empty: true });
	await quick(
		t,
		user,
		['0001-02-28', '0004-02-29', '0050-12-31', '0096-02-29', '0999-12-31', '9999-11-30'].map(
			(date) => ({ date, quick_name: 'alt', quick_calories: 100 })
		)
	);
	for (const [month, status] of [
		['0001-01', 500],
		['0001-02', 200],
		['0004-02', 200],
		['0050-12', 200],
		['0096-02', 200],
		['0099-12', 200],
		['0100-01', 200],
		['0999-12', 200],
		['1000-01', 200],
		['9999-11', 200],
		['9999-12', 500]
	] as const) {
		await t.req(user, 'GET', '/api/stats/calendar', { query: { month }, status });
	}
});
