import { createHash } from 'node:crypto';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-02';
const TOKENS = ['access_token', 'refresh_token'];
const HEX = 'a1b2c3d4'.repeat(8);

const installation = (id: string) => `/api/widgets/installations/${id}`;

const put = (t: Scenario, user: User, id: string, body: unknown, extra: object = {}) =>
	t.req(user, 'PUT', installation(id), { body, ...extra });

const mint = (t: Scenario, user: User, id: string, extra: object = {}) =>
	t.req(user, 'POST', `${installation(id)}/token`, { mask: TOKENS, ...extra });

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

scenario(
	'registering an installation',
	async (t) => {
		const user = await t.user({ empty: true });
		const id = t.id('one');
		await put(t, user, id, { environment: 'sandbox' });
		await put(t, user, id, { environment: 'production', pushToken: HEX.toUpperCase() });
		await t.compareRows();
		await put(t, user, id.toUpperCase(), {
			environment: 'production',
			pushToken: HEX,
			bundleId: 'com.example.app',
			unknown: 1
		});
		await put(t, user, id, { environment: 'sandbox', pushToken: null }, { as: 'session' });
		for (const body of [
			{},
			null,
			[],
			'x',
			{ environment: 'test' },
			{ environment: 'sandbox', pushToken: 'ab'.repeat(15) },
			{ environment: 'sandbox', pushToken: 'a'.repeat(401) },
			{ environment: 'sandbox', pushToken: 'g'.repeat(32) },
			{ environment: 'sandbox', pushToken: 7, bundleId: 'no-dot' },
			{ environment: 'sandbox', bundleId: null },
			{ environment: 'sandbox', bundleId: `a.${'b'.repeat(200)}` }
		]) {
			await put(t, user, id, body, { status: 400 });
		}
		await t.req(user, 'PUT', installation(id), { raw: '{', status: 400 });
		await put(t, user, 'nope', { environment: 'sandbox' }, { status: 400 });
		await t.req(null, 'PUT', installation(id), { body: {}, status: 401 });
		const narrow = await t.user({ empty: true, scopes: ['mcp:access'] });
		await put(t, narrow, id, {}, { status: 403 });
		await t.req(narrow, 'DELETE', installation(id), { status: 403 });
		await t.req(narrow, 'DELETE', installation('nope'), { status: 403 });
		await mint(t, narrow, id, { status: 403 });
	},
	{ refusals: true }
);

scenario('a push token names one device', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const [a, b] = [t.id('a'), t.id('b')];
	const token = createHash('sha256').update(t.salt).digest('hex');
	await put(t, user, a, { environment: 'sandbox', pushToken: token });
	await mint(t, user, a);
	// The same user's other installation takes it over, then another account.
	await put(t, user, b, { environment: 'sandbox', pushToken: token });
	await t.compareRows();
	await mint(t, user, b);
	await put(t, other, b, { environment: 'sandbox', pushToken: token });
	await t.compareRows();
	await put(t, user, b, { environment: 'sandbox' });
	await put(t, other, b, { environment: 'sandbox' });
});

scenario('ten installations are kept', async (t) => {
	const user = await t.user({ empty: true });
	for (let i = 0; i < 10; i++) {
		await t.sql(
			`INSERT INTO widget_installations (id, user_id, installation_id, access_family_id, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, '2026-03-01T00:00:00Z', $5)`,
			[
				t.id(`row-${i}`),
				user.id,
				t.id(`i-${i}`),
				t.id(`f-${i}`),
				`2026-03-${10 + (i % 5)}T00:00:00Z`
			]
		);
		await t.sql(
			`INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, expires_at, scopes, family_id)
			 VALUES ($1, 'bissbilanz-mobile', $2, $3, now() + interval '1 hour', '{widgets:read}', $4)`,
			[t.id(`t-${i}`), user.id, `hash-${t.salt}-${i}`, t.id(`f-${i}`)]
		);
	}
	await put(t, user, t.id('eleventh'), { environment: 'sandbox' });
	await t.compareRows();
	await mint(t, user, t.id('twelfth'));
	await t.compareRows();
});

scenario('the widget token', async (t) => {
	const user = await t.user();
	const id = t.id('phone');
	const first = await mint(t, user, id);
	const old = first.ref('access_token');
	await t.req(user, 'GET', '/api/widgets/summary', {
		as: 'none',
		query: { date: DAY },
		headers: bearer(old)
	});
	const second = await mint(t, user, id);
	const token = second.ref('access_token');
	const as = (access: string, extra: object = {}) => ({
		as: 'none' as const,
		headers: bearer(access),
		...extra
	});
	await t.req(user, 'GET', '/api/widgets/summary', as(old, { status: 401 }));
	await t.req(user, 'GET', '/api/widgets/summary', as(token, { query: { date: DAY } }));
	await t.req(user, 'GET', '/api/goals', as(token, { status: 403 }));
	await t.req(user, 'PUT', installation(id), as(token, { status: 403, body: {} }));
	await t.req(user, 'POST', `${installation(id)}/token`, as(token, { status: 403 }));
	// Refreshing keeps the narrow scope.
	const renewed = await t.req(null, 'POST', '/api/oauth/token', {
		raw: `grant_type=refresh_token&client_id=bissbilanz-mobile&refresh_token=${second.ref('refresh_token')}`,
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		mask: TOKENS
	});
	const current = renewed.ref('access_token');
	await t.req(user, 'GET', '/api/goals', as(current, { status: 403 }));
	await t.req(user, 'GET', '/api/widgets/summary', as(token, { status: 401 }));
	await t.req(user, 'DELETE', installation('nope'), as(current, { status: 400 }));
	await t.req(user, 'DELETE', installation(t.id('another')), as(current));
	await t.compareRows();
	await put(t, user, t.id('tablet'), { environment: 'sandbox' });
	await t.req(user, 'DELETE', installation(t.id('tablet')), as(current));
	await t.compareRows();
	await t.req(user, 'DELETE', installation(id), as(current));
	await t.compareRows();
	await t.req(user, 'GET', '/api/widgets/summary', as(current, { status: 401 }));
});

scenario('a widget token from before token families', async (t) => {
	const user = await t.user({ empty: true });
	await t.addToken(user.id, `narrow-${t.salt}`, ['widgets:read']);
	await t.sql(
		`UPDATE oauth_tokens SET family_id = NULL WHERE user_id = $1 AND scopes = '{widgets:read}'`,
		[user.id]
	);
	await t.req(user, 'DELETE', installation(t.id('one')), {
		as: 'none',
		headers: bearer(`narrow-${t.salt}`)
	});
	await t.compareRows();
});

scenario('removing an installation', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const id = t.id('mine');
	await mint(t, user, id);
	await t.req(other, 'DELETE', installation(id));
	await t.compareRows();
	await t.req(user, 'DELETE', installation(id), { as: 'session' });
	await t.compareRows();
	await t.req(user, 'DELETE', installation(id));
	await t.req(user, 'DELETE', installation('1234'), { status: 400 });
	await t.req(null, 'DELETE', installation(id), { status: 401 });
	await t.req(null, 'POST', `${installation(id)}/token`, { status: 401 });
	await mint(t, user, 'nope', { status: 400 });
});

scenario(
	'limits of an account',
	async (t) => {
		const user = await t.user({ empty: true });
		const id = t.id('one');
		for (let i = 0; i < 10; i++) await mint(t, user, id);
		await mint(t, user, id, { status: 429 });
		for (let i = 0; i < 30; i++) await put(t, user, id, { environment: 'sandbox' });
		await put(t, user, id, { environment: 'sandbox' }, { status: 429 });
		await put(t, user, id, {}, { status: 429 });
	},
	{ refusals: true }
);

scenario('the summary of nothing', async (t) => {
	const user = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/widgets/summary');
	await t.req(user, 'GET', '/api/widgets/summary', { as: 'session', query: { date: DAY } });
	for (const date of ['', 'today', '2026-3-2']) {
		await t.req(user, 'GET', '/api/widgets/summary', { query: { date }, status: 400 });
	}
	await t.req(user, 'GET', '/api/widgets/summary', { query: { date: '2026-13-45' }, status: 500 });
	await t.req(null, 'GET', '/api/widgets/summary', { status: 401 });
});

scenario('the summary of a day', async (t) => {
	const user = await t.user();
	const summary = (date?: string) =>
		t.req(user, 'GET', '/api/widgets/summary', { query: { date } });
	await summary(DAY);
	await summary('2026-03-01');
	const preferences = (activity: boolean, percent: number, zone: string) =>
		t.sql(
			`INSERT INTO user_preferences (user_id, activity_goal_adjustment, activity_credit_percent, time_zone)
			 VALUES ($1, $2, $3, $4)
			 ON CONFLICT (user_id) DO UPDATE SET activity_goal_adjustment = $2, activity_credit_percent = $3, time_zone = $4`,
			[user.id, activity, percent, zone]
		);
	await t.sql(
		`INSERT INTO day_properties (user_id, date, activity_calories, activity_note, water_ml)
		 VALUES ($1, $2, 437, 'Lauf', 1200)
		 ON CONFLICT (user_id, date) DO UPDATE SET activity_calories = 437`,
		[user.id, DAY]
	);
	await preferences(true, 50, 'Europe/Zurich');
	await summary(DAY);
	await preferences(false, 100, 'Pacific/Kiritimati');
	await summary(DAY);
	// Today in the user's zone, with entries of its own: meals named like numbers come first, and
	// only one is not, because the order of the others is the database's.
	const meals = ['Zweites Frühstück 🥐', '10', '2'];
	for (const [i, meal] of meals.entries()) {
		await t.sql(
			`INSERT INTO food_entries (id, user_id, date, meal_type, servings, quick_name, quick_calories, quick_protein, eaten_at)
			 VALUES ($1, $2, to_char(to_timestamp($3::float8) AT TIME ZONE 'Pacific/Kiritimati', 'YYYY-MM-DD')::date,
			         $4, 1.5, 'x', 333.3, 0.05, now())`,
			[t.id(`e-${i}`), user.id, t.now() / 1000, meal]
		);
	}
	await summary();
	await t.sql(`DELETE FROM user_goals WHERE user_id = $1`, [user.id]);
	await t.sql(`DELETE FROM weight_entries WHERE user_id = $1`, [user.id]);
	await summary();
});

scenario('meal types named like parts of an object', async (t) => {
	const user = await t.user({ empty: true });
	const client = mcp(t, user);
	await client.initialize();
	for (const [i, mealType] of ['constructor', '__proto__', '__PROTO__', 'toString'].entries()) {
		const date = `2026-04-0${i + 1}`;
		await t.req(user, 'POST', '/api/meal-types', {
			body: { name: mealType, sortOrder: i },
			status: 201
		});
		const entry = { date, mealType, servings: 1.5, quickName: 'x', quickCalories: 100.5 };
		await t.req(user, 'POST', '/api/entries', { body: entry, status: 201 });
		await t.req(user, 'GET', '/api/widgets/summary', { query: { date } });
		await t.req(user, 'GET', '/api/stats/meal-breakdown', { query: { date } });
		await client.call('get_daily_status', { date });
		await client.call('log_food', entry);
		await client.call('get_meal_breakdown', { startDate: date, endDate: date });
		await t.req(user, 'POST', '/api/ai-tasks', {
			body: { description: 'soup', date, mealType, source: 'web' },
			status: 201
		});
	}
});
