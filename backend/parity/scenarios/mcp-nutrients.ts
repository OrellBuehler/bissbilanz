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
	const written = await diary(t, user, { seed, end, days });
	return { user, end, written, client: await connected(t, user) };
};

const goals = (t: Scenario, user: User, fiber: number, sodium: number | null) =>
	t.sql(
		`insert into user_goals (user_id, calorie_goal, protein_goal, carb_goal, fat_goal, fiber_goal, sodium_goal)
		 values ($1, 2200, 140, 250, 70, $2, $3)
		 on conflict (user_id) do update set fiber_goal = excluded.fiber_goal, sodium_goal = excluded.sodium_goal`,
		[user.id, fiber, sodium]
	);

// Scenarios with a long diary run alone: rows without an order follow the plan.
scenario(
	'mcp nutrients: series and gaps',
	async (t) => {
		const { user, end, client } = await filled(t, 'Europe/Zurich', 51, 60);
		for (const name of ['get_extended_nutrients', 'get_daily_nutrients']) {
			for (const [startDate, endDate] of [
				[day(end, -20), end],
				[end, day(end, -1)],
				[day(end, -367), end],
				['2030-01-01', '2030-01-31'],
				['2026-02-30', '2026-03-02']
			]) {
				await client.call(name, { startDate, endDate });
			}
			await client.call(name, {});
		}
		const gaps = (args?: Record<string, unknown>) => client.call('get_nutrient_gaps', args);
		await gaps({});
		await gaps();
		await gaps({ includeAdequate: false });
		await gaps({ includeAdequate: true, topContributors: 0 });
		await gaps({ topContributors: 10, minCoverage: 0 });
		await gaps({ minCoverage: 1, biologicalSex: 'male' });
		await gaps({ startDate: day(end, -6) });
		await gaps({ endDate: day(end, -40) });
		await gaps({ startDate: end, endDate: day(end, -1) });
		await gaps({ startDate: day(end, -400), endDate: end });
		await gaps({ endDate: '2026-13-01' });
		await gaps({ startDate: '2026-02-30', endDate: '2026-03-02' });
		for (const args of [
			{ minCoverage: 2 },
			{ topContributors: 11 },
			{ topContributors: 1.5 },
			{ biologicalSex: 'other' },
			{ startDate: 'x' }
		]) {
			await gaps(args);
		}
		await goals(t, user, 45, 1500);
		for (const [set, sex] of [
			['ch', 'female'],
			['custom', 'male'],
			['other', null]
		]) {
			await preferences(t, user, { nutrient_reference_set: set, biological_sex: sex });
			await gaps({});
			await gaps({ biologicalSex: 'female', includeAdequate: false });
		}
		await t.sql(
			`update user_preferences set nutrient_reference_set = 'custom',
			 custom_nutrient_references = '{"iron": 1, "vitaminB3": 90, "calcium": 5}' where user_id = $1`,
			[user.id]
		);
		await gaps({});
		await goals(t, user, 0, null);
		await gaps({});
	},
	{ serial: true }
);

const KEYS = ['iron', 'calcium', 'vitaminC', 'vitaminB3', 'fiber', 'sodium'];

scenario(
	'mcp nutrients: sources of what is missing',
	async (t) => {
		const { user, client, written } = await filled(t, 'Europe/Zurich', 52, 45);
		const dataset = t.id('dataset');
		await t.sql(
			`insert into catalog_datasets (id, key, name, source, priority) values ($1, $2, 'Grundstock', 'test', 1)`,
			[dataset, dataset]
		);
		await t.sql(`insert into catalog_access (dataset_id, user_id) values ($1, $2)`, [
			dataset,
			user.id
		]);
		await insert(
			t,
			'catalog_foods',
			['Linsen rot', 'Linsen 100% _grün_', 'Linsenmehl\\x', 'Reis', 'Leeres'].map((name, i) => ({
				id: t.id(`catalog-${i}`),
				dataset_id: dataset,
				name,
				serving_size: 100,
				serving_unit: 'g',
				calories: i === 2 ? 0 : 320 + i,
				protein: 20,
				carbs: 40,
				fat: 2,
				fiber: 11,
				iron: i === 4 ? null : 6 + i,
				vitamin_c: i === 4 ? null : i
			}))
		);
		const call = (args?: Record<string, unknown>) => client.call('find_nutrient_sources', args);
		await call({ nutrients: ['iron'] });
		await call({ nutrients: KEYS });
		await call({ nutrients: ['vitaminB3'], limit: 3 });
		await call({ nutrients: ['iron', 'vitaminC'], limit: 30, includeFoods: false });
		await call({ nutrients: ['iron', 'vitaminC'], includeRecipes: false });
		await call({
			nutrients: ['iron'],
			includeFoods: false,
			includeRecipes: false,
			catalogQuery: '  Linsen  '
		});
		for (const catalogQuery of ['', '   ', '100%', '_grün_', 'mehl\\x', '%', 'nichts']) {
			await call({ nutrients: ['iron', 'fiber'], catalogQuery, limit: 30 });
		}
		await call({ nutrients: ['vitaminB3', 'iron'], deficits: { vitaminB3: 8 } });
		await call({ nutrients: ['iron', 'iron'], deficits: { iron: 3 } });
		await call({ nutrients: ['iron', 'calcium'], deficits: { iron: 0, calcium: -5 } });
		await call({ nutrients: ['iron', 'calcium'], deficits: { iron: 1e9, magnesium: 4 } });
		await call({ nutrients: ['sodium'] });
		await call({ nutrients: ['iron', 'nope', 'Iron', ''] });
		for (const args of [
			{},
			{ nutrients: [] },
			{ nutrients: [...KEYS, 'zinc'] },
			{ nutrients: ['iron'], limit: 0 },
			{ nutrients: ['iron'], limit: 31 },
			{ nutrients: ['iron'], deficits: { iron: 'x' } },
			{ nutrients: [1] }
		]) {
			await call(args);
		}
		// Nothing measured: only a deficit that was given ranks sources.
		await t.sql(`update foods set molybdenum = null, fluoride = null where user_id = $1`, [
			user.id
		]);
		await t.sql(`update foods set molybdenum = 5 where id = $1`, [written.foods[0]]);
		await call({ nutrients: ['molybdenum', 'fluoride'] });
		await call({ nutrients: ['molybdenum', 'fluoride', 'iron'], deficits: { molybdenum: 20 } });
		await call({ nutrients: ['molybdenum'], deficits: { molybdenum: 0 } });
	},
	{ serial: true }
);

scenario(
	'mcp nutrients: what a meal plan starts from',
	async (t) => {
		const { user, end, written, client } = await filled(t, 'Pacific/Auckland', 53, 50);
		const call = (args?: Record<string, unknown>) => client.call('get_meal_plan_context', args);
		await call({});
		await call();
		await goals(t, user, 30, 2000);
		await t.sql(
			`insert into custom_meal_types (user_id, name, sort_order) values ($1, 'Znüni', 1)`,
			[user.id]
		);
		const long = 'Sehr langer Name 🥐 '.repeat(8);
		await t.sql(`update foods set name = $2, is_favorite = true where id = $1`, [
			written.foods[1],
			long
		]);
		await t.sql(`update recipes set name = $2, is_favorite = true where id = $1`, [
			written.recipes[0],
			// The cut falls between the two halves of an emoji.
			'x'.repeat(76) + '🥐'.repeat(5)
		]);
		await t.sql(`update recipes set total_servings = 0.001 where id = $1`, [written.recipes[1]]);
		await insert(t, 'planned_meals', [
			{
				id: t.id('planned-1'),
				user_id: user.id,
				date: day(end, 1),
				meal_type: 'Dinner',
				food_id: written.foods[1],
				servings: 2,
				people: 3
			},
			{
				id: t.id('planned-2'),
				user_id: user.id,
				date: day(end, 9),
				meal_type: 'Lunch',
				quick_name: 'Kantine',
				servings: 1,
				people: 1
			}
		]);
		await call({});
		await call({ planDays: 31, analysisDays: 7, maxFoods: 1, maxRecipes: 1, maxGapNutrients: 1 });
		await call({ planDays: 1, analysisDays: 366, maxFoods: 100, maxRecipes: 50 });
		await call({ maxGapNutrients: 20 });
		for (const args of [
			{ planDays: 0 },
			{ planDays: 32 },
			{ analysisDays: 6 },
			{ analysisDays: 367 },
			{ maxFoods: 101 },
			{ maxRecipes: 0 },
			{ maxGapNutrients: 100 }
		]) {
			await call(args);
		}
		// Niacin short, and molybdenum known from a supplement alone.
		await t.sql(
			`update user_preferences set nutrient_reference_set = 'custom',
			 custom_nutrient_references = '{"vitaminB3": 1500, "molybdenum": 4000}' where user_id = $1`,
			[user.id]
		);
		await t.sql(`update foods set molybdenum = null, vitamin_b3 = 0.5 where user_id = $1`, [
			user.id
		]);
		await t.sql(`update foods set molybdenum = 50 where id = $1`, [written.foods[20]]);
		await t.sql(
			`delete from food_entries where user_id = $1 and food_id is null and recipe_id is null`,
			[user.id]
		);
		await call({ maxGapNutrients: 31 });
		await call({ maxGapNutrients: 20 });
		await client.call('get_nutrient_gaps', {});
		await preferences(t, user, { time_zone: 'Mars/Olympus' });
		await call({});
	},
	{ serial: true }
);

scenario('mcp nutrients: an account without anything', async (t) => {
	const user = await t.user({ empty: true });
	const client = await connected(t, user);
	const end = todayIn(t, 'UTC');
	await client.call('get_nutrient_gaps', {});
	await client.call('get_extended_nutrients', { startDate: day(end, -6), endDate: end });
	await client.call('get_daily_nutrients', { startDate: day(end, -6), endDate: end });
	await client.call('find_nutrient_sources', { nutrients: ['iron'] });
	await client.call('find_nutrient_sources', { nutrients: ['iron'], deficits: { iron: 5 } });
	await client.call('get_meal_plan_context', {});
});
