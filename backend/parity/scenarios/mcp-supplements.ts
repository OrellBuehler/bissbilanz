import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-02';
const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('supplements: status, logging and history', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	for (const date of [DAY, '2026-03-03', 'x']) await client.call('get_supplement_status', { date });
	await client.call('get_supplement_status', {});
	await bare.call('get_supplement_status', {});
	await client.read('supplements://status');
	await client.read('supplements://list');

	await client.call('log_supplement', {});
	await client.call('log_supplement', { name: '' });
	await client.call('log_supplement', { supplementId: '' });
	await client.call('log_supplement', { name: 'vitamin d', date: '2026-04-01' });
	await client.call('log_supplement', { name: 'MAGNES', date: '2026-04-01' });
	await client.call('log_supplement', { name: 'eisen', date: '2026-04-01' });
	await client.call('log_supplement', { name: 'nope' });
	await client.call('log_supplement', { supplementId: ids.supplementInactive, date: DAY });
	await client.call('log_supplement', { supplementId: ids.supplementDaily });
	await client.call('log_supplement', { supplementId: ids.supplementDaily });
	await client.call('log_supplement', { supplementId: NOBODY });
	await client.call('log_supplement', { supplementId: other.ids.supplementDaily });
	await client.call('log_supplement', { supplementId: 'x' });
	await client.call('log_supplement', { supplementId: ids.supplementDaily, date: 'x' });
	await t.sql('delete from supplement_ingredients where supplement_id = $1', [
		ids.supplementSpecificDays
	]);
	await client.call('log_supplement', { supplementId: ids.supplementSpecificDays });

	await client.call('get_supplement_status', { date: '2026-04-01' });
	await client.call('get_supplement_history', { from: '2026-03-01', to: '2026-04-30' });
	await client.call('get_supplement_history', { from: '2026-04-30', to: '2026-03-01' });
	await client.call('get_supplement_history', { from: '2024-03-01', to: '2026-03-01' });
	await client.call('get_supplement_history', { from: 'x', to: '2026-03-01' });
	await client.call('unlog_supplement', { supplementId: ids.supplementDaily, date: DAY });
	await client.call('unlog_supplement', { supplementId: ids.supplementDaily });
	await client.call('unlog_supplement', { supplementId: NOBODY });
	await client.call('unlog_supplement', { supplementId: 'x' });
});

scenario('supplements: create, change and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const { ids } = user;
	const made = await client.call('create_supplement', {
		name: 'Omega-3',
		scheduleRule: 'rrule:freq=weekly;byday=th,mo;interval=2',
		scheduleStartDate: '2026-01-01',
		timeOfDay: 'noon',
		reminderTimes: ['12:00'],
		ingredients: [
			{ food: { name: 'Omega-3', ingredientsText: '600 mg' } },
			{ foodId: ids.foodMagnesium, servings: 2 },
			{ food: { name: 'Zink', zinc: 10, iron: null }, servings: 0.5 }
		]
	});
	await client.call('create_supplement', {
		name: 'Daily',
		scheduleType: 'daily',
		isActive: false,
		ingredients: [{ food: { name: 'x' } }]
	});
	await client.call('create_supplement', { name: 'x', ingredients: [{ food: { name: 'x' } }] });
	await client.call('create_supplement', {
		name: 'x',
		scheduleRule: 'FREQ=YEARLY',
		ingredients: [{ food: { name: 'x' } }]
	});
	await client.call('create_supplement', {
		name: 'x',
		scheduleType: 'weekly',
		ingredients: [{ food: { name: 'x' } }]
	});
	await client.call('create_supplement', {
		name: 'x',
		scheduleType: 'daily',
		ingredients: [{ foodId: other.ids.foodFull }]
	});
	await client.call('create_supplement', {
		name: 'x',
		scheduleType: 'daily',
		scheduleStartDate: 'soon',
		ingredients: [{ food: { name: 'x' } }]
	});
	await client.call('create_supplement', {
		name: 'x',
		scheduleType: 'daily',
		ingredients: [{ servings: 1 }]
	});
	await client.call('list_supplements', {});
	await client.call('list_supplements', { activeOnly: false });
	const id = made.ref('supplementId');
	await client.call('update_supplement', { supplementId: id });
	await client.call('update_supplement', { supplementId: id, name: 'Omega', timeOfDay: null });
	await client.call('update_supplement', { supplementId: id, scheduleType: 'daily' });
	await client.call('update_supplement', {
		supplementId: id,
		scheduleRule: null,
		scheduleDays: [2],
		scheduleType: 'specific_days'
	});
	await client.call('update_supplement', {
		supplementId: id,
		ingredients: [{ food: { name: 'Omega-3', ingredientsText: '600 mg' } }]
	});
	await client.call('update_supplement', { supplementId: id, scheduleRule: 'nope' });
	await client.call('update_supplement', {
		supplementId: id,
		ingredients: [{ foodId: NOBODY }]
	});
	await client.call('update_supplement', { supplementId: NOBODY, name: 'x' });
	await client.call('update_supplement', {
		supplementId: other.ids.supplementDaily,
		ingredients: [{ food: { name: 'x' } }]
	});
	await client.call('update_supplement', { supplementId: 'x', name: 'x' });
	await client.call('list_supplements', { activeOnly: false });
	await client.call('delete_supplement', { supplementId: id });
	await client.call('delete_supplement', { supplementId: id });
	await client.call('delete_supplement', { supplementId: other.ids.supplementDaily });
	await client.call('delete_supplement', { supplementId: 'x' });
	await client.call('delete_supplement', { supplementId: ids.supplementDaily });
});

scenario('supplements: without ingredients, names and repeats', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const made = await client.call('create_supplement', {
		name: 'Leer',
		scheduleType: 'daily',
		ingredients: [{ food: { name: 'Leer' } }]
	});
	await t.sql(
		'delete from supplement_ingredients where supplement_id in (select id from supplements where user_id = $1 and name = $2)',
		[user.id, 'Leer']
	);
	await client.call('log_supplement', { supplementId: made.ref('supplementId') });
	await client.call('log_supplement', { name: 'LEER', date: '2026-04-01' });
	await client.call('log_supplement', { name: 'LEER', date: 'nonsense' });
	await client.call('log_supplement', { supplementId: 'nonsense' });
	await client.call('log_supplement', { supplementId: '', name: '' });
	await client.call('unlog_supplement', { supplementId: 'nonsense' });
	await client.call('delete_supplement', { supplementId: 'nonsense' });
	await client.call('update_supplement', { supplementId: 'nonsense', name: 'x' });
	await client.call('update_supplement', { supplementId: made.ref('supplementId') });
	await client.call('update_supplement', {
		supplementId: made.ref('supplementId'),
		ingredients: []
	});
});
