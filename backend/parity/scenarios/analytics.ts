import { day, diary, insert, preferences, random } from '../lib/diary';
import { scenario, type Answer, type Scenario, type User } from '../lib/scenario';

const ROUTES = [
	'weight-food',
	'nutrients-daily',
	'nutrients-extended',
	'meal-timing',
	'sleep-food',
	'food-diversity'
];

/**
 * The recipe sums of the extended nutrients read every user's recipes, so the order in
 * which the database adds them up, and with it the last digit, is not the same on two
 * copies with other ids in them: the same statement differs between the copies.
 */
const lastDigits = (ts: Answer, go: Answer) => {
	const [a, b] = [ts.json, go.json].map((json) =>
		JSON.stringify(json, (_, v) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v))
	);
	return a === b ? [] : [`differs\n    ts: ${a.slice(0, 900)}\n    go: ${b.slice(0, 900)}`];
};

const all = async (t: Scenario, user: User, startDate: string, endDate: string) => {
	for (const route of ROUTES) {
		await t.req(user, 'GET', `/api/analytics/${route}`, {
			query: { startDate, endDate },
			compare: route.startsWith('nutrients-') ? lastDigits : undefined
		});
	}
};

const gaps = (t: Scenario, user: User, query: Record<string, string | number>) =>
	t.req(user, 'GET', '/api/analytics/nutrient-gaps', { query });

const goals = (t: Scenario, user: User, fiber: number, sodium: number | null) =>
	t.sql(
		`insert into user_goals (user_id, calorie_goal, protein_goal, carb_goal, fat_goal, fiber_goal, sodium_goal)
		 values ($1, 2200, 140, 250, 70, $2, $3)
		 on conflict (user_id) do update set fiber_goal = excluded.fiber_goal, sodium_goal = excluded.sodium_goal`,
		[user.id, fiber, sodium]
	);

// Scenarios with a long diary run alone: rows without an order follow the plan, and
// with it the statistics other scenarios would change in the meantime.
scenario(
	'series over months',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Europe/Zurich' });
		await diary(t, user, { seed: 21, end: '2026-04-10', days: 220 });
		await all(t, user, '2025-10-20', '2026-04-10');
		await all(t, user, '2025-12-31', '2025-12-31');
		await all(t, user, '2030-01-01', '2030-01-31');
		await gaps(t, user, { startDate: '2025-10-20', endDate: '2026-04-10' });
		await gaps(t, user, { startDate: '2026-03-01', endDate: '2026-03-07' });
	},
	{ serial: true }
);

scenario(
	'gap report for every set of references and both sexes',
	async (t) => {
		const user = await t.user({ empty: true });
		await diary(t, user, { seed: 22, end: '2026-03-31', days: 40, gaps: 0.05 });
		const range = { startDate: '2026-02-20', endDate: '2026-03-31' };
		for (const set of ['us', 'ch', 'custom', 'other']) {
			await preferences(t, user, { nutrient_reference_set: set, biological_sex: null });
			for (const biologicalSex of ['male', 'female', '']) {
				await gaps(t, user, biologicalSex ? { ...range, biologicalSex } : range);
			}
		}
		await t.sql(
			`update user_preferences set nutrient_reference_set = 'custom', biological_sex = 'female',
			 custom_nutrient_references = $2::text::json where user_id = $1`,
			[
				user.id,
				JSON.stringify({
					vitaminC: 200,
					sodium: 1000,
					fiber: 1,
					vitaminB3: 3,
					iron: 100000,
					zinc: -2,
					calcium: '900',
					unknown: 5,
					manganese: 230,
					vitaminD: null,
					magnesium: 0
				})
			]
		);
		await gaps(t, user, range);
		for (const minCoverage of [0, 0.3, 0.9999, 1]) await gaps(t, user, { ...range, minCoverage });
		await preferences(t, user, { nutrient_reference_set: 'ch', biological_sex: 'male' });
		await gaps(t, user, range);
		// The user's own goals replace fiber and sodium.
		for (const [fiber, sodium] of [
			[30, 1500],
			[0.001, 0.001],
			[500, 100000],
			[1, null]
		] as const) {
			await goals(t, user, fiber, sodium);
			await gaps(t, user, range);
		}
		await t.sql(
			`update user_preferences set custom_nutrient_references = '[1]' where user_id = $1`,
			[user.id]
		);
		await preferences(t, user, { nutrient_reference_set: 'custom' });
		await gaps(t, user, range);
	},
	{ serial: true }
);

/** Entries with chosen nutrients, for the edges of coverage, floors and ties. */
const day_ = async (
	t: Scenario,
	user: User,
	date: string,
	entries: {
		food?: string;
		calories?: number;
		nutrients?: Record<string, number>;
		taken?: boolean;
	}[]
) =>
	insert(
		t,
		'food_entries',
		entries.map((entry, i) => ({
			id: t.id(`${user.id}-${date}-${i}`),
			user_id: user.id,
			date,
			meal_type: 'Lunch',
			servings: 1,
			food_id: entry.food ?? null,
			quick_name: entry.food ? null : 'Etwas',
			quick_calories: entry.food ? null : (entry.calories ?? 0),
			quick_nutrients: entry.nutrients ?? null,
			eaten_at: `${date}T12:${String(i).padStart(2, '0')}:00Z`
		}))
	);

scenario('floors from supplements, days without calories and equal sources', async (t) => {
	const user = await t.user({ empty: true });
	const r = random(3);
	const food = async (name: string, values: Record<string, unknown>) => {
		const id = t.id(`${user.id}-${name}`);
		await insert(t, 'foods', [
			{
				id,
				user_id: user.id,
				name,
				serving_size: 1,
				serving_unit: 'g',
				calories: 0,
				protein: 0,
				carbs: 0,
				fat: 0,
				fiber: 0,
				kind: 'food',
				...values
			}
		]);
		return id;
	};
	const d3 = await food('Vitamin D3', { kind: 'supplement', vitamin_d: 100, omega3: 0 });
	const omega = await food('Omega-3', { kind: 'supplement', omega3: 3, sodium: 5000 });
	const bread = await food('Brot', {
		calories: r.amount(300) + 100,
		protein: 9.5,
		iron: 2,
		vitamin_b3: 4,
		sodium: 3000
	});
	const same = await food('Zwilling', { calories: 100, iron: 2 });
	await day_(t, user, '2026-03-01', [
		{ food: bread },
		{ food: same },
		{ food: d3 },
		{ food: omega },
		{ calories: 500 }
	]);
	await day_(t, user, '2026-03-02', [{ food: bread }, { calories: 4000 }]);
	await day_(t, user, '2026-03-03', [{ food: d3 }]);
	await day_(t, user, '2026-03-04', [{ calories: 0, nutrients: { iron: 30, vitaminB3: 2 } }]);
	await day_(t, user, '2026-03-05', [
		{ calories: 800, nutrients: { sodium: 9000, omega6: 40 } },
		{ calories: 0 }
	]);
	for (const set of ['us', 'ch']) {
		await preferences(t, user, { nutrient_reference_set: set, biological_sex: 'female' });
		for (const [startDate, endDate] of [
			['2026-03-01', '2026-03-05'],
			['2026-03-03', '2026-03-03'],
			['2026-03-04', '2026-03-04'],
			['2026-03-02', '2026-03-02']
		]) {
			await gaps(t, user, { startDate, endDate });
		}
	}
	await all(t, user, '2026-03-01', '2026-03-05');
});

scenario('evenings and nights in the user zone, weight averages', async (t) => {
	for (const zone of ['Europe/Zurich', 'Pacific/Auckland', 'America/St_Johns', 'Asia/Kathmandu']) {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: zone });
		const instants = [
			'2026-03-28T16:00:00Z',
			'2026-03-28T23:30:00Z',
			'2026-03-29T00:59:59.999999Z',
			'2026-03-29T15:00:00Z',
			'2026-03-29T16:00:00.000Z',
			'2026-03-30T03:15:00Z'
		];
		await insert(
			t,
			'food_entries',
			instants.map((eaten_at, i) => ({
				id: t.id(`${user.id}-${i}`),
				user_id: user.id,
				date: day('2026-03-28', i >> 1),
				meal_type: 'Dinner',
				servings: 1.5,
				quick_calories: 100.1 * (i + 1),
				eaten_at
			}))
		);
		await insert(
			t,
			'sleep_entries',
			[0, 1, 2, 3, 9].map((n) => ({
				id: t.id(`${user.id}-sleep-${n}`),
				user_id: user.id,
				entry_date: day('2026-03-28', n),
				duration_minutes: 400 + n,
				quality: 3,
				logged_at: `${day('2026-03-28', n)}T08:00:00Z`
			}))
		);
		await insert(
			t,
			'weight_entries',
			[0, 1, 3, 9, 10, 11, 30].map((n, i) => ({
				id: t.id(`${user.id}-weight-${n}`),
				user_id: user.id,
				entry_date: day('2026-03-20', n),
				weight_kg: 80.15 - i * 0.37,
				logged_at: `${day('2026-03-20', n)}T06:00:00Z`
			}))
		);
		await all(t, user, '2026-03-19', '2026-04-30');
	}
});

scenario('nobody, nothing and the seeded diary', async (t) => {
	const empty = await t.user({ empty: true });
	const seeded = await t.user();
	for (const who of [empty, seeded]) {
		await all(t, who, '2026-02-01', '2026-03-31');
		await gaps(t, who, { startDate: '2026-02-01', endDate: '2026-03-31' });
		await gaps(t, who, {});
		await gaps(t, who, { startDate: '2026-02-01' });
		await gaps(t, who, { endDate: '2026-03-01' });
	}
	await t.req(seeded, 'GET', '/api/analytics/nutrient-gaps', { as: 'session' });
	for (const route of [...ROUTES, 'nutrient-gaps']) {
		await t.req(null, 'GET', `/api/analytics/${route}`, { status: 401 });
	}
});

scenario(
	'refused parameters',
	async (t) => {
		const user = await t.user();
		const bad: Record<string, string>[] = [
			{},
			{ startDate: '2026-01-01' },
			{ endDate: '2026-01-01' },
			{ startDate: '2026-02-01', endDate: '2026-01-01' },
			{ startDate: '2025-01-01', endDate: '2026-01-03' },
			{ startDate: '2026-02-30', endDate: '2026-03-01' },
			{ startDate: '', endDate: '' }
		];
		for (const route of ROUTES) {
			for (const query of bad) await t.req(user, 'GET', `/api/analytics/${route}`, { query });
		}
		for (const query of [
			{ startDate: 'x' },
			{ endDate: '2026-1-1' },
			{ biologicalSex: 'divers' },
			{ biologicalSex: '' },
			{ minCoverage: '2' },
			{ minCoverage: '-0.1' },
			{ minCoverage: 'abc' },
			{ minCoverage: '' },
			{ minCoverage: ' 0.5 ' },
			{ startDate: '2026-02-01', endDate: '2026-01-01' },
			{ startDate: '2025-01-01', endDate: '2026-01-03' }
		] as Record<string, string>[]) {
			await gaps(t, user, query);
		}
		for (const query of [
			{ endDate: '2026-13-45' },
			{ startDate: '2026-13-45' },
			{ startDate: '2026-02-30', endDate: '2026-03-01' },
			{ startDate: '2026-01-01', endDate: '2026-13-01' }
		] as Record<string, string>[]) {
			await t.req(user, 'GET', '/api/analytics/nutrient-gaps', { query, status: 500 });
		}
	},
	{ refusals: true }
);

scenario('a supplement whose amount is not a number', async (t) => {
	const user = await t.user({ empty: true });
	const supplement = t.id(`${user.id}-supplement`);
	await t.sql(
		`insert into supplements (id, user_id, name, schedule_type) values ($1, $2, 'Eisen', 'daily')`,
		[supplement, user.id]
	);
	await insert(
		t,
		'food_entries',
		[{}, { supplement_id: supplement, quick_nutrients: { iron: 'NaN', zinc: 'Infinity' } }].map(
			(extra, i) => ({
				id: t.id(`${user.id}-${i}`),
				user_id: user.id,
				date: '2026-03-01',
				meal_type: 'Lunch',
				servings: 1,
				quick_calories: i ? 0 : 500,
				eaten_at: `2026-03-01T0${7 + i}:00:00Z`,
				...extra
			})
		)
	);
	await gaps(t, user, { startDate: '2026-03-01', endDate: '2026-03-01' });
});
