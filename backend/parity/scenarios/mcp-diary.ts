import { preferences } from '../lib/diary';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-02';
const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('diary: the day and its entries', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	for (const date of [DAY, '2026-03-01', '2026-07-01']) {
		await client.call('get_daily_status', { date });
		await client.call('get_daily_status', { date, includeEntries: true });
		await client.call('list_entries', { date });
	}
	await client.call('get_daily_status', { date: DAY, includeEntries: false });
	await client.call('get_daily_status', {});
	await client.call('list_entries', {});
	await bare.call('get_daily_status', { includeEntries: true });
	await bare.call('list_entries', { date: DAY });
	for (const date of ['nonsense', '', '2026-02-31']) {
		await client.call('get_daily_status', { date });
		await client.call('list_entries', { date });
	}
	await client.read('diary://today');
	await client.read('status://today');
	await client.read(`diary://${DAY}`);
	await client.read(`status://${DAY}`);
	await client.read('status://nonsense');
});

scenario('diary: a day without goals and with odd preferences', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	await t.sql('delete from user_goals where user_id = $1', [user.id]);
	await client.call('get_daily_status', { date: DAY });
	await t.sql('delete from user_preferences where user_id = $1', [user.id]);
	await client.call('get_daily_status', { date: DAY });
	await t.sql(
		`insert into user_goals (user_id, calorie_goal, protein_goal, carb_goal, fat_goal, fiber_goal) values ($1, 2000, 0, 200, 70, 30)`,
		[user.id]
	);
	await client.call('get_daily_status', { date: DAY });
});

scenario(
	'diary: logging food',
	async (t) => {
		const user = await t.user();
		const other = await t.user();
		const client = await connected(t, user);
		const { ids } = user;
		const date = '2026-04-01';
		const created = await client.call('log_food', {
			date,
			mealType: 'breakfast',
			servings: 1.5,
			foodId: ids.foodFull,
			notes: 'Zmorge 🥐'
		});
		await client.call('log_food', {
			date,
			mealType: 'Brunch',
			servings: 2,
			recipeId: ids.recipeFull
		});
		await client.call('log_food', {
			date,
			mealType: 'Lunch',
			servings: 1,
			quickName: 'Fondue',
			quickCalories: 800.333,
			quickProtein: null,
			quickNutrients: { sodium: 1.5, caffeine: 0 },
			eatenAt: '2026-04-01T12:30:00+02:00'
		});
		await client.call('log_food', {
			date,
			mealType: 'Dinner',
			servings: 1,
			quickCalories: 100,
			quickNutrients: {}
		});
		await client.call('log_food', { mealType: 'Lunch', servings: 1, foodId: ids.foodFull });
		await client.call('log_food', { date, mealType: 'Zvieri', servings: 1, foodId: ids.foodFull });
		await client.call('log_food', { date, mealType: 'Lunch', servings: 1 });
		await client.call('log_food', { date, mealType: 'Lunch', servings: 1, quickCalories: 0 });
		await client.call('log_food', {
			date,
			mealType: 'Lunch',
			servings: 1,
			quickCalories: 5,
			quickNutrients: { nope: 1 }
		});
		await client.call('log_food', {
			date,
			mealType: 'Lunch',
			servings: 1,
			foodId: other.ids.foodFull
		});
		await client.call('log_food', { date, mealType: 'Lunch', servings: 1, recipeId: NOBODY });
		await client.call('log_food', { date, mealType: 'Lunch', servings: 0, foodId: ids.foodFull });
		await client.call('log_food', { date: '1800-01-01', mealType: 'Lunch', servings: 1 });

		const planned = { date, mealType: 'Dinner', servings: 2, foodId: ids.foodFull };
		await client.call('log_food', { ...planned, plannedMealId: ids.plannedFood });
		await client.call('log_food', { ...planned, plannedMealId: ids.plannedFood });
		await client.call('log_food', { ...planned, plannedMealId: ids.plannedLogged });
		await client.call('log_food', { ...planned, plannedMealId: NOBODY });
		await client.call('log_food', { ...planned, plannedMealId: other.ids.plannedCook });

		const entry = created.ref('entryId');
		await client.call('update_entry', { entryId: entry, servings: 3 });
		await client.call('update_entry', { entryId: entry, mealType: 'dinner', notes: null });
		await client.call('update_entry', { entryId: entry, date: '2026-04-02' });
		await client.call('update_entry', { entryId: entry, eatenAt: '2026-04-02T06:00:00Z' });
		await client.call('update_entry', {
			entryId: entry,
			quickName: 'x',
			quickCalories: null,
			quickNutrients: null,
			recipeId: ids.recipeHalf
		});
		await client.call('update_entry', { entryId: entry });
		await client.call('update_entry', { entryId: entry, mealType: 'Zvieri' });
		await client.call('update_entry', { entryId: entry, foodId: other.ids.foodFull });
		await client.call('update_entry', { entryId: NOBODY, servings: 3 });
		await client.call('update_entry', { entryId: other.ids.entryFood, servings: 3 });
		await client.call('update_entry', { entryId: 'x', servings: 3 });

		await client.call('delete_entry', { entryId: entry });
		await client.call('delete_entry', { entryId: entry });
		await client.call('delete_entry', { entryId: ids.entryQuick, date: '2026-04-01' });
		await client.call('delete_entry', { entryId: ids.entryFood, date: 'nonsense' });
		await client.call('delete_entry', { entryId: other.ids.entryFood });
		await client.call('delete_entry', { entryId: 'not-a-uuid' });

		await client.call('copy_entries', { fromDate: DAY, toDate: '2026-04-05' });
		await client.call('copy_entries', { fromDate: DAY });
		await client.call('copy_entries', { fromDate: '2026-07-01', toDate: '2026-04-05' });
		await client.call('copy_entries', { fromDate: 'x', toDate: '2026-04-05' });
		await client.call('copy_entries', { fromDate: DAY, toDate: 'x' });
	},
	{ anyOrder: true }
);

scenario('diary: a meal type the database cannot read', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const base = { date: '2026-04-01', servings: 1, quickCalories: 5 };
	// The check of the meal type runs before the write and throws; a failed write is returned.
	await client.call('log_food', { ...base, mealType: 'a\u0000b' });
	await client.call('log_food', { ...base, mealType: 'a\u0000b', servings: 0 });
	await client.call('log_food', { ...base, mealType: 'Lunch', notes: 'a\u0000b' });
	await client.call('update_entry', { entryId: user.ids.entryFood, mealType: 'a\u0000b' });
	await client.call('update_entry', { entryId: user.ids.entryFood, notes: 'a\u0000b' });
});

for (const [label, now] of [
	['spring', '2026-03-28T23:30:00Z'],
	['autumn', '2026-10-24T22:30:00Z']
] as const) {
	scenario(
		`diary: today by zone, ${label}`,
		async (t) => {
			for (const zone of [
				'Europe/Zurich',
				'Pacific/Kiritimati',
				'Pacific/Pago_Pago',
				'utc',
				'+05:30',
				'',
				'No/Where'
			]) {
				const user = await t.user();
				await preferences(t, user, { time_zone: zone });
				const client = await connected(t, user);
				const { ids } = user;
				await client.call('get_daily_status', {});
				await client.call('list_entries', {});
				await client.call('log_food', { mealType: 'Lunch', servings: 1, foodId: ids.foodFull });
				await client.call('copy_entries', { fromDate: '2026-03-02' });
				await client.call('get_supplement_status', {});
				const s = await client.call('create_supplement', {
					name: 'Zink',
					scheduleType: 'daily',
					ingredients: [{ food: { name: 'Zink' } }]
				});
				await client.call('log_supplement', { name: 'zin' });
				await client.call('unlog_supplement', { supplementId: s.ref('supplementId') });
				await client.call('log_sleep', { durationMinutes: 400, quality: 5 });
				await client.call('get_meal_plan', {});
				await client.call('create_shopping_list', {});
				await client.call('log_weight', { weightKg: 70 });
			}
		},
		{ profile: { name: `mcp diary ${label}`, now } }
	);
}
