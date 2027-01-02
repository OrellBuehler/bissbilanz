import { scenario, type Scenario, type User } from '../lib/scenario';

const URL = '/api/preferences';

const patch = (t: Scenario, user: User, body: unknown, status?: number) =>
	t.req(user, 'PATCH', URL, { body, status });

scenario('defaults, seeded row and guards', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	for (const who of [user, empty]) {
		await t.req(who, 'GET', URL);
		await t.req(who, 'GET', URL, { as: 'session' });
	}
	await t.req(null, 'GET', URL, { status: 401 });
	await t.req(null, 'PATCH', URL, { body: {}, status: 401 });
	await t.req(user, 'PATCH', URL, { raw: '{', status: 400 });
});

scenario('first write of an account', async (t) => {
	for (const body of [
		{},
		{ locale: 'de' },
		{ favoriteMealTimeframes: [] },
		{ showNotesWidget: false },
		{ showWaterWidget: false, showActivityWidget: false, showNotesWidget: false }
	]) {
		const user = await t.user({ empty: true });
		await patch(t, user, body);
		await patch(t, user, {});
	}
});

scenario('every field', async (t) => {
	const user = await t.user();
	const flags = [
		'showChartWidget',
		'showFavoritesWidget',
		'showSupplementsWidget',
		'showWeightWidget',
		'showMealBreakdownWidget',
		'showTopFoodsWidget',
		'showSleepWidget',
		'showFastingWidget',
		'showRecipeSuggestionsWidget',
		'showRatingPromptWidget',
		'aiTaskAutoLog',
		'aiResearchNutrients',
		'aiWebResearch',
		'aiRealServings',
		'aiTaskCreateFoods',
		'activityGoalAdjustment'
	];
	await patch(t, user, Object.fromEntries(flags.map((key) => [key, false])));
	await patch(t, user, Object.fromEntries(flags.map((key) => [key, true])));
	for (const body of [
		{ showDayPropertiesWidget: false },
		{ showWaterWidget: true },
		{ showWaterWidget: false, showDayPropertiesWidget: true },
		{ widgetOrder: ['daylog', 'chart', 'chart', 'streaks'] },
		{ widgetOrder: ['day-properties'] },
		{ widgetOrder: [] },
		{ mealOrder: ['Dinner', 'Zmittag 🥪 "quoted" \\ {a,b}', 'Dinner', 'Breakfast'] },
		{ mealOrder: [] },
		{ pinnedInsights: ['protein-distribution', 'protein-distribution'] },
		{ visibleNutrients: ['sodium', 'sodium', 'sugar'] },
		{ visibleNutrients: [] },
		{ startPage: 'favorites', favoriteTapAction: 'picker' },
		{ favoriteMealAssignmentMode: 'ask_meal', locale: 'de' },
		{ caloricLagDaysOverride: 3, biologicalSex: 'female', waterGoalMl: '2750' },
		{ caloricLagDaysOverride: null, biologicalSex: null, waterGoalMl: null },
		{ activityCreditPercent: 0 },
		{ todayHeroFigure: 'budget', nutrientReferenceSet: 'ch' },
		{ customNutrientReferences: { vitaminD: 25, iron: 12.5, manganese: 230 } },
		{ nutrientReferenceSet: 'custom' },
		{ customNutrientReferences: {} },
		{ customNutrientReferences: null },
		{ aiTaskProcessor: 'claude' },
		{ aiTaskProcessor: 'device' },
		{ timeZone: 'Europe/Zurich' },
		{ timeZone: 'utc' },
		{ trainingEnabled: true, effortPrompt: 'every', effortScale: 'rpe' },
		{ showTrainingWidget: true, widgetOrder: ['training', 'chart', 'daylog'] },
		{ hiddenMuscles: ['neck', 'made-up', 'neck'], trainingNotes: ['readiness', 'readiness'] },
		{ hiddenMuscles: [], trainingNotes: [] },
		{ maxHeartRate: 190, maxHeartRateSource: 'entered' },
		{ maxHeartRate: null, maxHeartRateSource: null },
		{ trainingEnabled: false, showTrainingWidget: false }
	]) {
		await patch(t, user, body);
		await t.req(user, 'GET', URL);
	}
});

scenario('"How was it?" off', async (t) => {
	const user = await t.user();
	await patch(t, user, { showRatingPromptWidget: false });
	// An app from before this field saves only what it knows.
	await patch(t, user, { showWeightWidget: false });
	await t.req(user, 'GET', URL);
	const fresh = await t.user({ empty: true });
	await t.req(fresh, 'GET', URL);
	await patch(t, fresh, { showRatingPromptWidget: false });
});

scenario(
	'"How was it?" refused',
	async (t) => {
		const user = await t.user();
		await patch(t, user, { showRatingPromptWidget: false });
		for (const value of [null, 'true', 1, []]) {
			await patch(t, user, { showRatingPromptWidget: value }, 400);
		}
		await t.req(user, 'GET', URL);
	},
	{ refusals: true }
);

const APPROVALS = [
	'chatAutoApproveAll',
	'chatAutoApproveDiaryDeletes',
	'chatAutoApproveLibraryDeletes',
	'chatAutoApproveLibraryChanges',
	'chatAutoApproveBulkChanges',
	'chatAutoApprovePreferences'
];

scenario('what the chat may do without asking', async (t) => {
	const user = await t.user();
	for (const key of APPROVALS) {
		await patch(t, user, { [key]: true });
		await t.req(user, 'GET', URL);
		await patch(t, user, { [key]: false });
	}
	await patch(t, user, Object.fromEntries(APPROVALS.map((key) => [key, true])));
	// An app from before these fields saves only what it knows.
	await patch(t, user, { showChartWidget: false, startPage: 'favorites', locale: 'de' });
	await t.req(user, 'GET', URL);
	for (const key of APPROVALS) {
		const fresh = await t.user({ empty: true });
		await patch(t, fresh, { [key]: true });
	}
});

scenario(
	'refused approvals of the chat',
	async (t) => {
		const user = await t.user();
		await patch(t, user, { chatAutoApproveBulkChanges: true });
		for (const key of APPROVALS) {
			for (const value of [null, 'true', 1, []]) await patch(t, user, { [key]: value }, 400);
		}
		await patch(t, user, { chatAutoApproveEverything: true }, 400);
		await t.req(user, 'GET', URL);
	},
	{ refusals: true }
);

scenario(
	'refused values',
	async (t) => {
		const user = await t.user();
		for (const body of [
			[],
			null,
			'x',
			{ nope: 1 },
			{ widgetOrder: ['nope'] },
			{ widgetOrder: null },
			{ waterGoalMl: 249 },
			{ waterGoalMl: 10001 },
			{ waterGoalMl: 'much' },
			{ activityCreditPercent: 101 },
			{ activityCreditPercent: 2.5 },
			{ visibleNutrients: ['calories'] },
			{ pinnedInsights: ['nope'] },
			{ todayHeroFigure: 'Eaten' },
			{ nutrientReferenceSet: 'de' },
			{ customNutrientReferences: { nope: 1 } },
			{ customNutrientReferences: { manganese: 231, iron: -1 } },
			{ timeZone: 'Mars/Olympus' },
			{ timeZone: 'x'.repeat(65) },
			{ locale: 'fr' },
			{ trainingEnabled: 'yes' },
			{ showTrainingWidget: 'yes' },
			{ effortPrompt: 'first', effortScale: 'borg' },
			{ hiddenMuscles: ['Upper Chest', 'x'.repeat(65)] },
			{ hiddenMuscles: Array(61).fill('neck') },
			{ trainingNotes: ['low_food', 'nope'] },
			{ trainingNotes: Array(4).fill('low_food') },
			{ maxHeartRate: 59 },
			{ maxHeartRate: 180.5, maxHeartRateSource: 'guessed' },
			{ maxHeartRate: '180' },
			{ mealOrder: [''] },
			{ favoriteMealTimeframes: [{ mealType: 'Lunch', startTime: '12:00' }] },
			{ favoriteMealTimeframes: [{ mealType: 'Lunch', startTime: '12:00', endTime: '24:00' }] },
			{ favoriteMealTimeframes: [{ mealType: 'Lunch', startTime: '12:60', endTime: '13:00' }] },
			{ favoriteMealTimeframes: [{ mealType: 'Lunch', startTime: '13:00', endTime: '13:00' }] },
			{ favoriteMealTimeframes: [{ mealType: '   ', startTime: '12:00', endTime: '13:00' }] },
			{
				favoriteMealTimeframes: [
					{ mealType: 'Lunch', startTime: '12:00', endTime: '13:00' },
					{ mealType: 'Dinner', startTime: '12:59', endTime: '19:00' }
				]
			},
			{
				favoriteMealTimeframes: [
					{
						mealType: 'Lunch',
						customMealTypeId: t.id('nobody'),
						startTime: '12:00',
						endTime: '13:00'
					}
				]
			}
		]) {
			await t.req(user, 'PATCH', URL, { body });
		}
	},
	{ refusals: true }
);

scenario('favourite meal windows', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const add = (who: User, name: string, sortOrder: number) =>
		t.req(who, 'POST', '/api/meal-types', { body: { name, sortOrder }, status: 201 });
	const snack = await add(user, 'Znüni', 2);
	const late = await add(user, 'Lunch', 1);
	const foreign = await add(other, 'Fremd', 1);
	const id = snack.ref('mealType.id');
	await patch(t, user, {
		favoriteMealTimeframes: [
			{ mealType: ' Dinner ', startTime: '18:00', endTime: '21:00' },
			{ mealType: 'ignored', customMealTypeId: id, startTime: '09:00', endTime: '10:30' },
			{ mealType: 'Breakfast', customMealTypeId: null, startTime: '00:00', endTime: '09:00' },
			{ mealType: 'x', customMealTypeId: id, startTime: '10:30', endTime: '11:00' },
			{
				mealType: 'y',
				customMealTypeId: late.ref('mealType.id'),
				startTime: '23:00',
				endTime: '23:59'
			}
		]
	});
	await t.req(user, 'GET', URL);
	await patch(t, user, { mealOrder: ['Znüni', 'Fremd', 'Snacks'] });
	await patch(
		t,
		user,
		{
			favoriteMealTimeframes: [
				{
					mealType: 'x',
					customMealTypeId: foreign.ref('mealType.id'),
					startTime: '01:00',
					endTime: '02:00'
				}
			]
		},
		400
	);
	// The id in another case finds the row but not the name.
	const rows = await t.sql(
		`select id from custom_meal_types where user_id = $1 and name = 'Znüni'`,
		[user.id]
	);
	const upper = (side: 'ts' | 'go') => (rows[side] as { id: string }[])[0].id.toUpperCase();
	await patch(t, user, {
		favoriteMealTimeframes: [
			{
				mealType: 'Gross',
				customMealTypeId: t.refOf({ ts: upper('ts'), go: upper('go') }),
				startTime: '03:00',
				endTime: '04:00'
			}
		]
	});
	await patch(t, user, { favoriteMealTimeframes: [] });
});

scenario('last write wins', async (t) => {
	const user = await t.user();
	const at = (time: string) => ({ 'x-client-edited-at': time });
	const send = (body: unknown, time: string, status?: number) =>
		t.req(user, 'PATCH', URL, { body, headers: at(time), status });
	await send({ startPage: 'favorites' }, '2020-01-01T00:00:00Z', 409);
	await send({ nope: true }, '2020-01-01T00:00:00Z', 400);
	await send({ startPage: 'favorites' }, '2999-01-01T00:00:00Z');
	await send({ locale: 'de' }, 'nonsense');
	const empty = await t.user({ empty: true });
	await t.req(empty, 'PATCH', URL, { body: {}, headers: at('2020-01-01T00:00:00Z') });
});

scenario('stored values are tidied', async (t) => {
	const user = await t.user();
	await patch(t, user, {});
	await t.sql(
		`update user_preferences set widget_order = '{chart,nope,chart}', meal_order = '{Brunch,Lunch,Lunch}',
		 visible_nutrients = '{sodium,zzz,sodium}', pinned_insights = '{a,a}', ai_task_processor = 'claude',
		 today_hero_figure = 'sideways', nutrient_reference_set = 'mars',
		 hidden_muscles = '{neck,x,neck}', training_notes = '{a,a}', effort_scale = 'mars',
		 custom_nutrient_references = '{"vitaminD": 20, "iron": 1.5, "x": 1, "2": 3}' where user_id = $1`,
		[user.id]
	);
	await t.sql(`update users set locale = null where id = $1`, [user.id]);
	await t.req(user, 'GET', URL);
});

scenario(
	'a failing statement is a server error',
	async (t) => {
		const user = await t.user();
		await t.sql(`create function parity_refuse() returns trigger language plpgsql as
			$$ begin raise exception 'refused' using errcode = '23P01'; end $$`);
		await t.sql(`create trigger parity_refuse before insert on favorite_meal_timeframes
			for each row when (new.user_id = '${user.id}') execute function parity_refuse()`);
		try {
			const window = { mealType: 'Lunch', startTime: '12:00', endTime: '13:00' };
			await patch(t, user, { locale: 'de', favoriteMealTimeframes: [window] }, 500);
			await t.req(user, 'GET', URL);
		} finally {
			await t.sql(`drop trigger parity_refuse on favorite_meal_timeframes`);
			await t.sql(`drop function parity_refuse()`);
		}
	},
	{ serial: true }
);

scenario(
	'odd values',
	async (t) => {
		const user = await t.user();
		for (const timeZone of [
			'+01:00',
			'-0930',
			'+01',
			'europe/ZURICH',
			'GMT',
			'gmt',
			'UTC+1',
			'Etc/GMT+5',
			'US/Pacific',
			'EST5EDT',
			'EST',
			' UTC',
			'',
			'Asia/Calcutta',
			'America/Godthab',
			'Factory',
			'localtime'
		]) {
			await t.req(user, 'PATCH', URL, { body: { timeZone } });
		}
		for (const waterGoalMl of [
			'',
			' 300 ',
			'0x200',
			'1e3',
			true,
			[],
			[500],
			['500'],
			{},
			-0,
			250.0000001
		]) {
			await t.req(user, 'PATCH', URL, { body: { waterGoalMl } });
		}
		for (const raw of [
			'{"customNutrientReferences":{"__proto__":1,"iron":2}}',
			'{"customNutrientReferences":{"constructor":1}}',
			'{"customNutrientReferences":{"iron":1e-320,"vitaminD":5e-7,"calcium":1e21}}',
			'{"customNutrientReferences":{"iron":1e-320,"vitaminD":5e-7}}',
			'{"customNutrientReferences":{"iron":"2"}}',
			'{"customNutrientReferences":[1]}',
			'{"customNutrientReferences":{"iron":1e999}}',
			'{"__proto__":{"locale":"de"}}',
			'{"locale":"de","locale":"en","startPage":"favorites"}',
			'{"activityCreditPercent":1e1}',
			'{"caloricLagDaysOverride":"3"}',
			'{"showChartWidget":null}',
			'{"mealOrder":null}',
			'{"favoriteMealTimeframes":null}',
			'{"favoriteMealTimeframes":[{"mealType":"a","startTime":"01:00","endTime":"02:00","extra":1}]}',
			'{"mealOrder":["a\\u0000b"]}'
		]) {
			const status = raw.includes('u0000') ? 500 : undefined;
			await t.req(user, 'PATCH', URL, {
				raw,
				headers: { 'content-type': 'application/json' },
				status
			});
		}
		await t.req(user, 'PATCH', URL, {
			body: { mealOrder: Array.from({ length: 51 }, (_, i) => `m${i}`) }
		});
		await t.req(user, 'GET', URL);
	},
	{ refusals: true }
);
