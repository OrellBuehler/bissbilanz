import { scenario } from '../lib/scenario';

const food = (name: string, ingredientsText?: string, more: object = {}) => ({
	name,
	servingSize: 1,
	servingUnit: 'g',
	calories: 0,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0,
	ingredientsText,
	...more
});

scenario('review: foods behind ingredients over logs, sharing and deletes', async (t) => {
	const user = await t.user({ empty: true });
	const create = (name: string, ingredients: object[]) =>
		t.req(user, 'POST', '/api/supplements', {
			body: { name, scheduleRule: 'FREQ=DAILY', scheduleStartDate: '2026-01-01', ingredients }
		});
	const one = await create('Eins', [
		{ food: food('Magnesium', '400 mg'), sortOrder: 1 },
		{ food: food('Magnesium', '400 mg'), servings: 2, sortOrder: 2 }
	]);
	const id = one.ref('supplement.id');
	const shared = one.ref('supplement.ingredients.0.foodId');
	const two = await create('Zwei', [{ foodId: shared, servings: 3 }]);
	const patch = (ingredients: object[]) =>
		t.req(user, 'PATCH', `/api/supplements/${id}`, { body: { ingredients } });
	const history = () =>
		t.req(user, 'GET', '/api/supplements/history', {
			query: { from: '2026-03-01', to: '2026-03-31' }
		});
	const log = `/api/supplements/${id}/log`;
	await t.req(user, 'POST', log, { body: { date: '2026-03-01' } });
	await t.req(user, 'POST', log, { body: { date: '2026-03-01' } });
	// Both rows match the same stored food.
	await patch([
		{ food: food('magnesium', '400 mg'), sortOrder: 1 },
		{ food: food('Magnesium', '400.0 mg'), sortOrder: 2 }
	]);
	await patch([{ food: food('Zink', '10 mg'), sortOrder: 1 }]);
	await t.req(user, 'POST', log, { body: { date: '2026-03-01' } });
	await t.req(user, 'POST', log, { body: { date: '2026-03-02' } });
	await history();
	await t.compareRows();
	await t.req(user, 'DELETE', `${log}/2026-03-01`);
	await history();
	await t.req(user, 'DELETE', `/api/supplements/${two.ref('supplement.id')}`);
	await t.compareRows();
	await t.req(user, 'DELETE', `/api/supplements/${id}`);
	await history();
	await t.compareRows();
});

scenario(
	'review: stored schedules nobody can read',
	async (t) => {
		const user = await t.user({ empty: true });
		const insert = (name: string, type: string, days: string | null, rule: string | null) =>
			t.sql(
				`INSERT INTO supplements (id, user_id, name, schedule_type, schedule_days, schedule_rule, schedule_start_date)
				VALUES ($1, $2, $3, $4, ${days === null ? 'NULL' : `'{${days}}'`}, $5, '2026-01-05')`,
				[t.id(name), user.id, name, type, rule]
			);
		await insert('unreadable', 'every_other_day', null, 'FREQ=YEARLY');
		await insert('empty', 'weekly', '1', '');
		await insert('nothing', 'weekly', null, null);
		await insert('both', 'specific_days', '', 'junk');
		const read = async () => {
			await t.req(user, 'GET', '/api/supplements');
			for (const date of ['2026-01-05', '2026-01-06', '2026-01-12'])
				await t.req(user, 'GET', `/api/supplements/${date}/checklist`);
		};
		await read();
		const patch = (name: string, body: object) =>
			t.req(user, 'PATCH', `/api/supplements/${t.id(name)}`, { body });
		await patch('unreadable', { scheduleType: 'every_other_day' });
		await patch('empty', { scheduleDays: [1] });
		await patch('nothing', { scheduleType: 'weekly' });
		await patch('nothing', { name: 'nothing still' });
		await patch('nothing', { scheduleDays: [2, 2] });
		await patch('both', { scheduleRule: null });
		await patch('both', { scheduleRule: null, scheduleDays: [6] });
		await read();
	},
	{ refusals: true }
);
