import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-02';
const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('settings: goals and day properties', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const goals = { calorieGoal: 2000, proteinGoal: 120, carbGoal: 200, fatGoal: 60, fiberGoal: 30 };
	await client.call('get_goals');
	await bare.call('get_goals');
	await client.call('update_goals', goals);
	await client.call('update_goals', {
		...goals,
		sodiumGoal: null,
		sugarGoal: 40,
		targetWeightKg: 70.5,
		targetDate: '2026-09-01'
	});
	await bare.call('update_goals', goals);
	await client.call('update_goals', { ...goals, targetDate: 'soon' });
	await client.call('update_goals', { ...goals, calorieGoal: 0 });
	await client.call('get_goals');
	await client.read('goals://current');

	for (const date of [DAY, '2026-03-01', '2026-07-01', 'x']) {
		await client.call('get_day_properties', { date });
	}
	await client.call('set_day_properties', { date: '2026-04-01' });
	await client.call('set_day_properties', { date: '2026-04-01', waterMl: 500 });
	await client.call('set_day_properties', {
		date: '2026-04-01',
		isFastingDay: true,
		notes: 'Znüni 🍎',
		activityCalories: 300,
		activityNote: 'Velo'
	});
	await client.call('set_day_properties', { date: '2026-04-01', activityCalories: null });
	await client.call('set_day_properties', {
		date: '2026-04-01',
		isFastingDay: false,
		notes: null,
		waterMl: null,
		activityNote: null
	});
	await client.call('get_day_properties', { date: '2026-04-01' });
	await client.call('set_day_properties', { date: 'x', waterMl: 1 });
	await client.call('delete_day_properties', { date: DAY });
	await client.call('delete_day_properties', { date: DAY });
	await client.call('delete_day_properties', { date: 'x' });
});

scenario('settings: preferences', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	await client.call('get_preferences');
	await bare.call('get_preferences');
	await client.call('update_preferences', {});
	await client.call('update_preferences', { locale: 'en', aiTaskProcessor: 'device' });
	await bare.call('update_preferences', { showChartWidget: false });
	await client.call('update_preferences', { showRatingPromptWidget: false });
	await client.call('update_preferences', {
		widgetOrder: ['water', 'water', 'chart'],
		visibleNutrients: ['sodium', 'sodium', 'iron'],
		pinnedInsights: ['nova-score', 'nova-score'],
		startPage: 'dashboard',
		waterGoalMl: null,
		todayHeroFigure: 'eaten'
	});
	await client.call('update_preferences', {
		mealOrder: ['lunch', ' BRUNCH ', 'Lunch', 'breakfast', 'Nachmittagsjause 🍵']
	});
	await client.call('update_preferences', { mealOrder: ['Lunch', 'Zvieri'] });
	await client.call('update_preferences', { mealOrder: [] });
	await client.call('update_preferences', {
		favoriteMealTimeframes: [
			{ mealType: 'lunch', startTime: '11:00', endTime: '13:00' },
			{ mealType: 'brunch', startTime: '09:00', endTime: '11:00' },
			{
				mealType: ' Brunch',
				customMealTypeId: ids.mealBrunch,
				startTime: '14:00',
				endTime: '15:00'
			}
		]
	});
	await client.call('update_preferences', {
		favoriteMealTimeframes: [
			{ mealType: 'Lunch', customMealTypeId: ids.mealBrunch, startTime: '11:00', endTime: '13:00' }
		]
	});
	await client.call('update_preferences', {
		favoriteMealTimeframes: [
			{ mealType: 'Brunch', customMealTypeId: NOBODY, startTime: '11:00', endTime: '13:00' }
		]
	});
	await client.call('update_preferences', {
		favoriteMealTimeframes: [{ mealType: 'Zvieri', startTime: '11:00', endTime: '13:00' }]
	});
	await client.call('update_preferences', {
		favoriteMealTimeframes: [
			{ mealType: 'Lunch', startTime: '11:00', endTime: '13:00' },
			{ mealType: 'Dinner', startTime: '12:00', endTime: '14:00' }
		]
	});
	await client.call('update_preferences', { favoriteMealTimeframes: [] });
	await client.call('update_preferences', {
		nutrientReferenceSet: 'custom',
		customNutrientReferences: { iron: 12 },
		activityGoalAdjustment: true,
		activityCreditPercent: 30
	});
	await client.call('update_preferences', { customNutrientReferences: { nope: 12 } });
	await client.call('update_preferences', { customNutrientReferences: null });
	await client.call('get_preferences');
	await bare.call('get_preferences');
});

scenario('settings: meal types', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	await client.call('list_meal_types');
	await bare.call('list_meal_types');
	await bare.call('create_meal_type', { name: '  Zvieri  ' });
	await bare.call('create_meal_type', { name: 'Znüni' });
	await client.call('create_meal_type', { name: 'Zvieri' });
	const made = await client.call('create_meal_type', { name: 'Znacht', sortOrder: 2147483647 });
	await client.call('create_meal_type', { name: 'After' });
	await client.call('create_meal_type', { name: 'brunch' });
	await client.call('create_meal_type', { name: ' LUNCH ' });
	await client.call('create_meal_type', { name: '   ' });
	const id = made.ref('mealTypeId');
	await client.call('update_meal_type', { mealTypeId: id });
	await client.call('update_meal_type', { mealTypeId: id, name: 'Znacht', sortOrder: 4 });
	await client.call('update_meal_type', { mealTypeId: id, name: 'ZNACHT' });
	await client.call('update_meal_type', { mealTypeId: id, name: 'Brunch' });
	await client.call('update_meal_type', { mealTypeId: id, name: 'Snacks' });
	await client.call('update_meal_type', { mealTypeId: id, name: '  ' });
	await client.call('update_meal_type', { mealTypeId: id, sortOrder: 7 });
	await client.call('update_meal_type', { mealTypeId: ids.mealBrunch, name: ' Spätstück ' });
	await client.call('update_meal_type', { mealTypeId: NOBODY, name: 'x' });
	await client.call('update_meal_type', { mealTypeId: other.ids.mealBrunch, name: 'x' });
	await client.call('delete_meal_type', { mealTypeId: id });
	await client.call('delete_meal_type', { mealTypeId: id });
	await client.call('delete_meal_type', { mealTypeId: ids.mealBrunch });
	await client.call('delete_meal_type', { mealTypeId: other.ids.mealBrunch });
	await client.call('list_meal_types');
});

scenario('settings: reminders', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const { ids } = user;
	await client.call('list_reminders');
	const made = await client.call('create_reminder', {
		kind: 'meal',
		mealType: 'lunch',
		time: '12:00'
	});
	await client.call('create_reminder', { kind: 'meal', mealType: 'Lunch', time: '12:00' });
	await client.call('create_reminder', {
		kind: 'meal',
		mealType: ' brunch',
		time: '10:30',
		weekdays: [6, 0, 6]
	});
	await client.call('create_reminder', { kind: 'meal', mealType: 'Zvieri', time: '16:00' });
	await client.call('create_reminder', { kind: 'meal', time: '16:00' });
	await client.call('create_reminder', { kind: 'weight', mealType: 'Lunch', time: '07:00' });
	await client.call('create_reminder', { kind: 'weight', time: '07:00', weekdays: [] });
	await client.call('create_reminder', { kind: 'sleep', time: '22:00', weekdays: [1] });
	await client.call('create_reminder', {
		kind: 'sleep',
		mealType: null,
		time: '23:00',
		enabled: false
	});
	await client.call('create_reminder', { kind: 'sleep', time: '25:00' });
	const id = made.ref('reminderId');
	await client.call('update_reminder', { reminderId: id });
	await client.call('update_reminder', { reminderId: id, time: '12:30' });
	await client.call('update_reminder', { reminderId: id, mealType: 'DINNER', enabled: false });
	await client.call('update_reminder', { reminderId: id, mealType: null });
	await client.call('update_reminder', { reminderId: id, mealType: 'Zvieri' });
	await client.call('update_reminder', { reminderId: id, kind: 'weight' });
	await client.call('update_reminder', { reminderId: id, kind: 'meal' });
	await client.call('update_reminder', { reminderId: id, kind: 'meal', mealType: 'Snacks' });
	await client.call('update_reminder', { reminderId: id, weekdays: [2, 1] });
	await client.call('update_reminder', {
		reminderId: ids.reminderSleep,
		time: '07:00',
		kind: 'weight',
		weekdays: [0, 1, 2, 3, 4, 5, 6]
	});
	await client.call('update_reminder', { reminderId: NOBODY, time: '12:00' });
	await client.call('update_reminder', { reminderId: other.ids.reminderMeal, time: '12:00' });
	await client.call('delete_reminder', { reminderId: id });
	await client.call('delete_reminder', { reminderId: id });
	await client.call('delete_reminder', { reminderId: other.ids.reminderMeal });
	await client.call('list_reminders');
});

scenario('settings: meal names that are members of an object', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const made = await client.call('create_meal_type', { name: 'Znacht' });
	for (const name of ['constructor', ' Constructor ', '__proto__', 'toString']) {
		await client.call('create_reminder', { kind: 'meal', mealType: name, time: '08:00' });
		await client.call('update_preferences', { mealOrder: [name, 'lunch'] });
		await client.call('update_preferences', {
			favoriteMealTimeframes: [{ mealType: name, startTime: '08:00', endTime: '09:00' }]
		});
		await client.call('create_meal_type', { name });
		await client.call('update_meal_type', { mealTypeId: made.ref('mealTypeId'), name });
	}
	await client.call('list_meal_types');
});
