import { day, diary, insert } from '../lib/diary';
import { scenario, type Scenario, type User } from '../lib/scenario';

const ask = (
	t: Scenario,
	user: User | null,
	query: Record<string, string>,
	status?: number,
	as?: 'session'
) => t.req(user, 'GET', '/api/maintenance', { query, status, as });

const range = (startDate: string, endDate: string) => ({ startDate, endDate });

// Alone: rows without an order follow the database's statistics.
scenario(
	'maintenance calories over a long diary',
	async (t) => {
		const user = await t.user({ empty: true });
		await diary(t, user, { seed: 31, end: '2026-04-10', days: 150 });
		for (const query of [
			range('2025-11-12', '2026-04-10'),
			range('2026-03-01', '2026-03-28'),
			range('2026-03-01', '2026-03-08'),
			range('2026-03-01', '2026-03-03'),
			{ ...range('2026-01-01', '2026-03-31'), muscleRatio: '0' },
			{ ...range('2026-01-01', '2026-03-31'), muscleRatio: '1' },
			{ ...range('2026-01-01', '2026-03-31'), muscleRatio: '0.123456' },
			{ ...range('2026-01-01', '2026-03-31'), muscleRatio: ' ' },
			{ ...range('2026-01-01', '2026-03-31'), muscleRatio: '' }
		]) {
			await ask(t, user, query);
		}
		await ask(t, user, range('2026-01-01', '2026-03-31'), undefined, 'session');
	},
	{ serial: true }
);

scenario(
	'too little to say anything',
	async (t) => {
		const user = await t.user({ empty: true });
		const window = range('2026-03-01', '2026-03-31');
		const weigh = (date: string, kg: number) =>
			insert(t, 'weight_entries', [
				{
					id: t.id(`${user.id}-${date}`),
					user_id: user.id,
					entry_date: date,
					weight_kg: kg,
					logged_at: `${date}T06:00:00Z`
				}
			]);
		await ask(t, user, window);
		await weigh('2026-03-02', 80);
		await ask(t, user, window);
		await weigh('2026-03-03', 79.5);
		await ask(t, user, window);
		await insert(t, 'day_properties', [
			{ user_id: user.id, date: '2026-03-04', is_fasting_day: true }
		]);
		await ask(t, user, window);
		await ask(t, user, range('2026-03-02', '2026-03-03'));
		await ask(t, user, range('2026-03-03', '2026-03-02'));
		await insert(t, 'food_entries', [
			{
				id: t.id('food'),
				user_id: user.id,
				date: '2026-03-02',
				meal_type: 'Lunch',
				servings: 2.5,
				quick_calories: 812.6,
				eaten_at: '2026-03-02T12:00:00Z'
			}
		]);
		await ask(t, user, window);
		await ask(t, user, range('2026-03-02', '2026-03-02'));
		for (let n = 10; n < 14; n++) await weigh(day('2026-03-01', n), 90 - n * 0.9);
		await ask(t, user, window);
		await ask(t, user, range('2026-13-01', '2026-14-01'), 500);
		await ask(t, user, range('2026-03-01', '2026-02-30'), 500);
	},
	{ refusals: true }
);

scenario(
	'refused parameters',
	async (t) => {
		const user = await t.user();
		for (const query of [
			{},
			{ startDate: '2026-01-01' },
			{ endDate: '2026-01-01' },
			{ startDate: '', endDate: '2026-01-01' },
			{ startDate: 'x', endDate: '2026-01-01' },
			{ startDate: '2026-01-01', endDate: 'x' },
			{ ...range('2026-01-01', '2026-02-01'), muscleRatio: '1.01' },
			{ ...range('2026-01-01', '2026-02-01'), muscleRatio: '-1' },
			{ ...range('2026-01-01', '2026-02-01'), muscleRatio: 'viel' },
			{ ...range('2026-01-01', '2026-02-01'), muscleRatio: 'Infinity' }
		] as Record<string, string>[]) {
			await ask(t, user, query);
		}
		await ask(t, user, range('2026-02-01', '2026-03-31'));
		await ask(t, null, range('2026-02-01', '2026-03-31'), 401);
	},
	{ refusals: true }
);
