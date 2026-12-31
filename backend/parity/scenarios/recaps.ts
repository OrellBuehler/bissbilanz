import { diary, insert, preferences, type DiaryOptions } from '../lib/diary';
import { scenario, type Scenario, type User } from '../lib/scenario';

const at = (name: string, now: string) => ({ profile: { name: `recaps ${name}`, now } });

const BEFORE = at('30 december', '2026-12-30T11:00:00Z');
const UNLOCKED = at('31 december', '2026-12-31T11:00:00Z');
const NEW_YEAR = at('1 january', '2027-01-01T11:00:00Z');
const LAST_DAY = at('7 january', '2027-01-07T11:00:00Z');
const SETTLED = at('8 january', '2027-01-08T11:00:00Z');

const year = (t: Scenario, user: User, options: Partial<DiaryOptions> = {}) =>
	diary(t, user, { seed: 41, end: '2026-12-31', days: 420, entries: [1, 4], ...options });

const list = (t: Scenario, user: User) => t.req(user, 'GET', '/api/recaps');
const open = (t: Scenario, user: User, y: number | string = 2026, status?: number) =>
	t.req(user, 'GET', `/api/recaps/${y}`, { status });
const share = (
	t: Scenario,
	user: User,
	items: unknown,
	y: number | string = 2026,
	status?: number
) => t.req(user, 'PATCH', `/api/recaps/${y}`, { body: { shareItems: items }, status });

const snapshot = (
	t: Scenario,
	user: User,
	y: number,
	values: { finalized?: string; share?: string[] | null; data?: unknown } = {}
) =>
	insert(t, 'year_recaps', [
		{
			user_id: user.id,
			year: y,
			version: 1,
			data: values.data ?? {
				version: 1,
				year: y,
				zzz: [1.5, { b: 2, a: 'ü' }],
				2: true,
				days: null
			},
			share_items: values.share ?? null,
			finalized_at: values.finalized ?? null,
			created_at: '2026-02-01T08:00:00Z',
			updated_at: '2026-02-01T08:00:00Z'
		}
	]);

const more = (t: Scenario, user: User, name: string, date: string) =>
	insert(t, 'food_entries', [
		{
			id: t.id(name),
			user_id: user.id,
			date,
			meal_type: 'Dinner',
			servings: 9,
			quick_name: ' Festmahl ',
			quick_calories: 1234.5,
			eaten_at: `${date}T19:00:00Z`
		}
	]);

scenario(
	'the running year before it is unlocked',
	async (t) => {
		const user = await t.user({ empty: true });
		const admin = await t.user({ empty: true, admin: true });
		for (const who of [user, admin]) {
			await preferences(t, who, { time_zone: 'UTC' });
			await year(t, who);
		}
		await snapshot(t, admin, 2025, {
			share: ['days', 'weight'],
			finalized: '2026-01-10T00:00:00Z'
		});
		await list(t, user);
		await list(t, admin);
		await open(t, user, 2026, 404);
		await open(t, admin);
		await open(t, admin, 2027, 404);
		await open(t, admin, 2025);
		await share(t, user, ['days'], 2026, 404);
		// A stored row of a year not yet unlocked is shown as it is.
		await snapshot(t, user, 2027, { share: [] });
		await open(t, user, 2027);
		await list(t, user);
		// An admin with a diary too short for a review.
		const short = await t.user({ admin: true });
		await list(t, short);
		await open(t, short, 2026, 404);
	},
	{ ...BEFORE, refusals: true }
);

scenario(
	'unlocked already where the day has begun',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Pacific/Kiritimati', water_goal_ml: 1500 });
		await year(t, user, { seed: 42 });
		await list(t, user);
		await open(t, user);
	},
	BEFORE
);

scenario(
	'created on the first open and calculated again',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Europe/Zurich' });
		await year(t, user, { seed: 43 });
		await snapshot(t, user, 2024, { share: ['sleep'], finalized: '2025-01-10T00:00:00Z' });
		await snapshot(t, user, 2025, { share: ['days', 'weight'], finalized: '2026-01-10T00:00:00Z' });
		await list(t, user);
		await open(t, user);
		await t.req(user, 'GET', '/api/recaps/2026', { as: 'session' });
		await share(t, user, ['streak', 'days', 'streak', 'calories', 'days']);
		await more(t, user, 'feast', '2026-12-24');
		await open(t, user);
		await share(t, user, []);
		await open(t, user);
		await list(t, user);
		await open(t, user, 2025);
		await open(t, user, 2023, 404);
		await open(t, user, 2027, 404);
	},
	{ ...UNLOCKED, refusals: true }
);

scenario(
	'still calculated in January',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'America/Los_Angeles' });
		await year(t, user, { seed: 44, end: '2027-01-01', days: 380, gaps: 0.3 });
		await list(t, user);
		await open(t, user);
		await more(t, user, 'late', '2026-12-31');
		await open(t, user);
	},
	NEW_YEAR
);

scenario(
	'the last day of changes',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Australia/Adelaide' });
		await year(t, user, { seed: 45, end: '2027-01-07', days: 300 });
		await snapshot(t, user, 2026, { share: ['meals'] });
		await open(t, user);
		await list(t, user);
	},
	LAST_DAY
);

scenario(
	'frozen after 7 January',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Europe/Zurich' });
		await year(t, user, { seed: 46 });
		await open(t, user);
		await more(t, user, 'too-late', '2026-12-30');
		await open(t, user);
		await share(t, user, ['type', 'water']);
		await open(t, user);
		await list(t, user);

		const kept = await t.user({ empty: true });
		await snapshot(t, kept, 2026, { finalized: '2027-01-08T00:00:00Z', share: ['days'] });
		await open(t, kept);
		await list(t, kept);

		// A diary that has become too short keeps the snapshot it had.
		const emptied = await t.user({ empty: true });
		await snapshot(t, emptied, 2026);
		await open(t, emptied);
		await list(t, emptied);

		const nothing = await t.user({ empty: true });
		await open(t, nothing, 2026, 404);
		await list(t, nothing);

		// A year of supplements alone counts as no diary.
		const pills = await t.user({ empty: true });
		const written = await year(t, pills, { seed: 47, days: 90, entries: [0, 0], gaps: 0 });
		void written;
		await open(t, pills, 2026, 404);
		await list(t, pills);
	},
	{ ...SETTLED, refusals: true }
);

scenario(
	'two readers freeze a year at once',
	async (t) => {
		const user = await t.user({ empty: true });
		await year(t, user, { seed: 48, days: 100 });
		await Promise.all([open(t, user), open(t, user)]);
		await open(t, user);
	},
	SETTLED
);

scenario(
	'refused requests',
	async (t) => {
		const user = await t.user();
		await list(t, user);
		for (const y of ['abc', '1999', '2201', '2026.5', '1e3', ' ', 'Infinity', '-2026']) {
			await open(t, user, y);
			await share(t, user, ['days'], y);
		}
		for (const y of ['0x7ea', '2026.0', '2000', '2200']) await open(t, user, y, 404);
		await snapshot(t, user, 2026);
		for (const items of [undefined, null, 'days', ['x'], [1], Array(14).fill('days')]) {
			await share(t, user, items);
		}
		await share(t, user, Array(13).fill('days'));
		await share(t, user, ['days'], 2025);
		await t.req(user, 'PATCH', '/api/recaps/2026', {
			raw: '{',
			headers: { 'content-type': 'application/json' }
		});
		await t.req(user, 'PATCH', '/api/recaps/abc', { raw: '{' });
		await t.req(user, 'PATCH', '/api/recaps/2026', { body: [] });
		await t.req(user, 'PATCH', '/api/recaps/2026', { body: { shareItems: ['days'], more: 1 } });
		await t.req(user, 'PATCH', '/api/recaps/2026', {
			as: 'session',
			body: { shareItems: ['days'] }
		});
		await t.req(null, 'GET', '/api/recaps', { status: 401 });
		await t.req(null, 'GET', '/api/recaps/abc', { status: 401 });
		await t.req(null, 'PATCH', '/api/recaps/2026', { body: {}, status: 401 });
		await t.req(user, 'DELETE', '/api/recaps/2026', { status: 405 });
	},
	{ ...UNLOCKED, refusals: true }
);

scenario(
	'a diary that shrinks while the review is still open',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'UTC' });
		const written = await year(t, user, { seed: 49, days: 200 });
		// Two entries of one supplement on a day count it once.
		await insert(
			t,
			'food_entries',
			[1, 2].map((n) => ({
				id: t.id(`dose-${n}`),
				user_id: user.id,
				date: '2026-12-20',
				meal_type: 'Breakfast',
				servings: 1,
				supplement_id: written.supplements[0],
				food_id: written.foods[19 + n],
				eaten_at: `2026-12-20T07:0${n}:00Z`
			}))
		);
		await open(t, user);
		await t.sql('delete from food_entries where user_id = $1', [user.id]);
		await open(t, user);
		await list(t, user);
	},
	NEW_YEAR
);

scenario(
	'an empty share choice, and a snapshot of odd json',
	async (t) => {
		const user = await t.user({ empty: true });
		await year(t, user, { seed: 61, days: 200 });
		await t.sql(
			`insert into year_recaps (user_id, year, version, data, share_items, finalized_at)
			 values ($1, 2025, 1, $2::text::jsonb, '{}', '2026-01-09T00:00:00Z')`,
			[
				user.id,
				'{"b":1e-7,"a":[1e21,123456789012345678,0.10,100.0,-0.0],"__proto__":{"x":"\\u2028<é"},"10":1,"9":2,"ü":"\\ud83d\\ude00","":null}'
			]
		);
		await open(t, user, 2025);
		await open(t, user);
		await share(t, user, []);
		await open(t, user);
		for (const y of ['+2026', ' 2026 ', '2026e0', '02026']) {
			await open(t, user, encodeURIComponent(y));
		}
	},
	SETTLED
);

scenario(
	'still the seventh far in the west',
	async (t) => {
		const user = await t.user({ empty: true });
		await preferences(t, user, { time_zone: 'Etc/GMT+12' });
		await year(t, user, { seed: 62, days: 200 });
		await open(t, user);
		await list(t, user);
	},
	SETTLED
);
