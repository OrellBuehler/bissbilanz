import { unordered } from '../lib/normalize';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';

// The entries of a day are read without an order.
const anyOrder: RequestOptions = {
	compare: (ts, go) => {
		const [a, b] = [ts, go].map((answer) => unordered(answer.text));
		return a === b ? [] : [`differs\n    ts: ${a}\n    go: ${b}`];
	}
};

const food = (name: string, ingredientsText?: string | null, more: object = {}) => ({
	name,
	servingSize: 1,
	servingUnit: 'g',
	calories: 0,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0,
	...(ingredientsText === undefined ? {} : { ingredientsText }),
	...more
});

const simple = (name: string, more: object = {}) => ({
	name,
	scheduleRule: 'FREQ=DAILY',
	scheduleStartDate: '2026-01-01',
	ingredients: [{ food: food(name, '1 g') }],
	...more
});

const lists = async (t: Scenario, user: User) => {
	await t.req(user, 'GET', '/api/supplements');
	await t.req(user, 'GET', '/api/supplements', { query: { all: 'true' } });
};

scenario('list, one, checklist and history of the seeded world', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	for (const who of [user, empty]) {
		await lists(t, who);
		await t.req(who, 'GET', '/api/supplements/today');
		for (const date of ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2025-12-31']) {
			await t.req(who, 'GET', `/api/supplements/${date}/checklist`);
		}
		await t.req(who, 'GET', '/api/supplements/history', {
			query: { from: '2026-01-01', to: '2026-12-31' }
		});
	}
	await t.req(user, 'GET', '/api/supplements', { as: 'session', query: { all: 'yes' } });
	for (const id of ['supplementDaily', 'supplementSpecificDays', 'supplementInactive'] as const) {
		await t.req(user, 'GET', `/api/supplements/${user.ids[id]}`);
		await t.req(empty, 'GET', `/api/supplements/${user.ids[id]}`, { status: 404 });
	}
	await t.req(user, 'GET', '/api/supplements/nope', { status: 400 });
	await t.req(user, 'GET', `/api/supplements/${t.id('missing')}`, { status: 404 });
	await t.req(user, 'GET', '/api/supplements/today/checklist', { status: 400 });
	await t.req(user, 'GET', '/api/supplements/2026-02-30/checklist', { status: 500 });
	await t.req(user, 'GET', '/api/supplements/history', { status: 400 });
	await t.req(user, 'GET', '/api/supplements/history', {
		query: { from: '2026-01-01' },
		status: 400
	});
	await t.req(user, 'GET', '/api/supplements/history', {
		query: { from: '2026-13-01', to: '2026-01-01' },
		status: 500
	});
	for (const path of [
		'/api/supplements',
		'/api/supplements/today',
		'/api/supplements/history',
		'/api/supplements/2026-03-02/checklist',
		`/api/supplements/${user.ids.supplementDaily}`
	]) {
		await t.req(null, 'GET', path, { status: 401 });
	}
});

scenario('schedules written by rule and by the legacy fields', async (t) => {
	const user = await t.user({ empty: true });
	// Each its own name: rows that tie have no order.
	let count = 0;
	const create = (schedule: object, more: object = {}) =>
		t.req(user, 'POST', '/api/supplements', {
			body: {
				name: `Zink ${++count}`,
				ingredients: [{ food: food('Zink', '10 mg') }],
				...schedule,
				...more
			}
		});
	await create({ scheduleType: 'daily' });
	await create({ scheduleType: 'daily', scheduleDays: [] });
	await create({ scheduleType: 'daily', scheduleDays: null, scheduleStartDate: null });
	await create({ scheduleType: 'every_other_day' });
	await create({ scheduleType: 'weekly', scheduleDays: [3, 1, 3] });
	await create({ scheduleRule: ' rrule:byday=th,mo;freq=weekly;interval=2 ' });
	await create({ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=-1,15', scheduleType: 'weekly' });
	await create({ scheduleRule: 'FREQ=DAILY;INTERVAL=3', scheduleDays: [1] });
	await create({ scheduleRule: null, scheduleType: 'daily' });
	const all = await create(
		{ scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH' },
		{
			timeOfDay: 'anytime',
			reminderTimes: ['20:00', '08:00', '20:00'],
			isActive: 'no',
			sortOrder: '7',
			scheduleStartDate: '2026-02-04'
		}
	);
	const id = all.ref('supplement.id');
	const patch = (body: object, extra: object = {}) =>
		t.req(user, 'PATCH', `/api/supplements/${id}`, { body, ...extra });
	await lists(t, user);
	// An old app saving what it was shown keeps the rule.
	await patch({ name: 'Zink neu', scheduleType: 'specific_days', scheduleDays: [1, 4] });
	await patch({ scheduleDays: [4, 1] });
	await patch({ scheduleType: 'specific_days' });
	await patch({ scheduleDays: [2] });
	await patch({ scheduleType: 'every_other_day' });
	await patch({ scheduleType: 'daily' });
	await patch({ scheduleRule: null });
	await patch({ scheduleRule: null, scheduleType: 'every_other_day' });
	await patch({ scheduleRule: 'FREQ=MONTHLY;BYMONTHDAY=1' });
	await patch({ scheduleType: 'daily', scheduleDays: null });
	await patch({ scheduleType: 'weekly' }, { status: 400 });
	await patch({ scheduleType: 'weekly', scheduleDays: [] }, { status: 400 });
	await patch({ scheduleType: 'weekly', scheduleDays: [0, 6] });
	await patch({ scheduleDays: null }, { status: 400 });
	await patch({ scheduleStartDate: '2026-05-05' });
	await patch({ scheduleStartDate: null, timeOfDay: null, reminderTimes: null });
	await patch({ timeOfDay: 'evening', reminderTimes: [], isActive: true, sortOrder: -3 });
	await patch({});
	await patch({ scheduleRule: 'FREQ=YEARLY' }, { status: 400 });
	await patch({ scheduleStartDate: '2026-02-30' }, { status: 500 });
	for (const date of ['2026-02-28', '2026-03-01', '2026-03-31', '2026-04-04', '2026-05-07']) {
		await t.req(user, 'GET', `/api/supplements/${date}/checklist`);
	}
	await t.req(user, 'GET', '/api/supplements/today');
});

scenario('ingredients, doses read into nutrients and resent ingredients', async (t) => {
	const user = await t.user();
	const created = await t.req(user, 'POST', '/api/supplements', {
		body: simple('Kombi', {
			ingredients: [
				{ food: food('Magnesium', '400 mg', { barcode: '7610000000017' }) },
				{ food: food('Vitamin D3', '4000 IU'), servings: '2', sortOrder: 20 },
				{ food: food('Omega-3', '600 mg'), sortOrder: 1 },
				{ food: food('Fish oil', '1000 mg', { brand: 'X' }) },
				{ food: food('Zink', '10 mg', { zinc: 12 }) },
				{ food: food('Protein', '1 g', { protein: 1, calories: 4 }) },
				{ food: food('Selen') },
				{ foodId: user.ids.foodFull, servings: 0.5 },
				{ foodId: user.ids.foodMagnesium }
			]
		})
	});
	const id = created.ref('supplement.id');
	const patch = (ingredients: object[], extra: object = {}) =>
		t.req(user, 'PATCH', `/api/supplements/${id}`, { body: { ingredients }, ...extra });
	// What the apps send on a save: the same names and doses, one serving each.
	await patch([
		{ food: food(' magnesium ', '400.0 mg') },
		{ food: food('Vitamin D3', '4000 iu') },
		{ food: food('Vitamin D3', '4000 IU'), servings: 3 },
		{ food: food('Selen') },
		{ food: food('Fish oil', '1000 mg') },
		{ food: food('Zink', '10 mg', { zinc: 12 }) },
		{ food: food('Omega-3', '700 mg') }
	]);
	await patch([{ food: food('Magnesium', '400 mg') }]);
	await patch([{ foodId: t.id('missing') }], { status: 404 });
	await patch([{ food: food('Iod', '150 µg') }, { foodId: t.id('missing') }], { status: 404 });
	await patch([], { status: 400 });
	await patch([{ servings: 1 }], { status: 400 });
	await patch([{ food: food('a', '1'), foodId: user.ids.foodFull }], { status: 400 });
	await t.req(user, 'GET', `/api/supplements/${id}`);

	// A food without contents, referenced by id, is filled when saved.
	await t.sql(
		`UPDATE foods SET magnesium = NULL, name = 'Magnesium', ingredients_text = '300 mg' WHERE id = $1`,
		[user.ids.foodMagnesium]
	);
	await t.req(user, 'PATCH', `/api/supplements/${user.ids.supplementSpecificDays}`, {
		body: { ingredients: [{ foodId: user.ids.foodMagnesium, servings: 2 }] }
	});
	// And one kept by name and dose.
	await t.sql(`UPDATE foods SET magnesium = NULL WHERE id = $1`, [user.ids.foodMagnesium]);
	await t.req(user, 'PATCH', `/api/supplements/${user.ids.supplementSpecificDays}`, {
		body: { ingredients: [{ food: food('magnesium', '300.0 mg') }] }
	});
	// A regular food is left as it is.
	await t.sql(`UPDATE foods SET kind = 'food', ingredients_text = '300 mg' WHERE id = $1`, [
		user.ids.foodMagnesium
	]);
	await t.sql(`UPDATE foods SET magnesium = NULL WHERE id = $1`, [user.ids.foodMagnesium]);
	await t.req(user, 'PATCH', `/api/supplements/${user.ids.supplementSpecificDays}`, {
		body: { ingredients: [{ foodId: user.ids.foodMagnesium }] }
	});

	const other = await t.user();
	await t.req(other, 'POST', '/api/supplements', {
		body: simple('fremd', { ingredients: [{ foodId: user.ids.foodFull }] }),
		status: 404
	});
	await lists(t, user);
});

scenario('create and change refused, conflicts and deletes', async (t) => {
	const user = await t.user();
	const other = await t.user();
	for (const body of [
		{},
		null,
		[],
		simple(''),
		simple('x'.repeat(201)),
		{ name: 'a', ingredients: [{ food: food('a') }] },
		{ name: 'a', scheduleType: 'weekly', ingredients: [{ food: food('a') }] },
		{ name: 'a', scheduleType: 'hourly', ingredients: [] },
		simple('a', { reminderTimes: ['8:00'] }),
		simple('a', { timeOfDay: 'night' })
	]) {
		await t.req(user, 'POST', '/api/supplements', { body, status: 400 });
	}
	await t.req(user, 'POST', '/api/supplements', { raw: '{', status: 400 });
	await t.req(user, 'POST', '/api/supplements', {
		body: simple('a', { scheduleStartDate: '2026-02-30' }),
		status: 500
	});
	await t.req(user, 'POST', '/api/supplements', {
		body: simple('😀 Umlaut ä', { reminderTimes: ['23:59'] }),
		headers: { 'x-client-edited-at': '2026-03-05T00:00:00Z' }
	});
	await t.req(null, 'POST', '/api/supplements', { body: simple('a'), status: 401 });

	const path = `/api/supplements/${user.ids.supplementDaily}`;
	const old = { 'x-client-edited-at': '2026-01-01T00:00:00Z' };
	const newer = { 'x-client-edited-at': '2030-01-01T00:00:00Z' };
	await t.req(user, 'PATCH', path, { body: { name: 'alt' }, headers: old, status: 409 });
	await t.req(user, 'PATCH', path, {
		body: { scheduleType: 'daily', ingredients: [{ food: food('a') }] },
		headers: old,
		status: 409
	});
	await t.req(user, 'PATCH', path, { body: { name: 'neu' }, headers: newer });
	await t.req(other, 'PATCH', path, { body: { name: 'x' }, status: 404 });
	await t.req(other, 'PATCH', path, { body: { scheduleType: 'daily' }, status: 404 });
	await t.req(other, 'PATCH', path, {
		body: { scheduleType: 'daily' },
		headers: newer,
		status: 409
	});
	await t.req(user, 'PATCH', path, { body: { name: 5 }, status: 400 });
	await t.req(user, 'PATCH', '/api/supplements/nope', { body: {}, status: 400 });
	await t.req(null, 'PATCH', path, { body: {}, status: 401 });

	await t.req(user, 'DELETE', path, { headers: old, status: 409 });
	await t.req(other, 'DELETE', path);
	await t.compareRows();
	await t.req(user, 'DELETE', path);
	await t.req(user, 'DELETE', path);
	await t.req(user, 'DELETE', path, { headers: newer });
	await t.req(user, 'DELETE', `/api/supplements/${user.ids.supplementSpecificDays}`, {
		headers: newer
	});
	// The backing food is shared with the paused one and goes with the last of them.
	await t.req(user, 'DELETE', `/api/supplements/${user.ids.supplementInactive}`);
	await t.req(null, 'DELETE', path, { status: 401 });
	await t.req(user, 'DELETE', '/api/supplements/nope', { status: 400 });
	await lists(t, user);
	await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-02' }, ...anyOrder });
});

scenario('log a day and take it back', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const two = await t.req(user, 'POST', '/api/supplements', {
		body: simple('Doppelt', {
			ingredients: [
				{ foodId: user.ids.foodMagnesium, servings: 0.1 },
				{ foodId: user.ids.foodVitaminD },
				{ foodId: user.ids.foodMagnesium, servings: 0.2 }
			]
		})
	});
	const log = `/api/supplements/${two.ref('supplement.id')}/log`;
	await t.req(user, 'POST', log, { body: { date: '2026-03-05' } });
	await t.req(user, 'POST', log, { body: { date: '2026-03-05' } });
	await t.req(user, 'POST', log, { body: {} });
	await t.req(user, 'POST', log);
	await t.req(user, 'POST', log, { raw: 'not json' });
	await t.req(user, 'POST', log, { body: null, status: 400 });
	await t.req(user, 'POST', log, { body: [], status: 400 });
	await t.req(user, 'POST', log, { body: { date: 'gestern' }, status: 400 });
	await t.req(user, 'POST', log, { body: { date: '2026-02-30' }, status: 500 });
	await t.req(other, 'POST', log, { body: { date: '2026-03-05' }, status: 404 });
	await t.req(user, 'POST', `/api/supplements/${t.id('missing')}/log`, { status: 404 });
	await t.req(user, 'POST', '/api/supplements/nope/log', { status: 400 });
	await t.req(null, 'POST', log, { status: 401 });
	await t.req(user, 'POST', `/api/supplements/${user.ids.supplementDaily}/log`, {
		body: { date: '2026-03-02' }
	});
	await t.req(user, 'GET', '/api/supplements/2026-03-05/checklist');
	await t.req(user, 'GET', '/api/supplements/history', {
		query: { from: '2026-03-01', to: '2026-12-31' }
	});
	await t.req(user, 'GET', '/api/supplements/today');
	await t.compareRows();

	await t.req(other, 'DELETE', log, { query: { date: '2026-03-05' } });
	await t.req(user, 'DELETE', log, { status: 400 });
	await t.req(user, 'DELETE', log, { query: { date: '5.3.2026' }, status: 400 });
	await t.req(user, 'DELETE', log, { query: { date: '2026-02-30' }, status: 500 });
	await t.req(user, 'DELETE', log, { query: { date: '2026-03-05' } });
	await t.req(user, 'DELETE', `${log}/nope`, { status: 400 });
	await t.req(user, 'DELETE', `${log}/2026-03-05`);
	await t.req(user, 'DELETE', `/api/supplements/${user.ids.supplementDaily}/log/2026-03-02`);
	await t.req(null, 'DELETE', `${log}/2026-03-05`, { status: 401 });
	await t.req(null, 'DELETE', log, { status: 401 });
	await t.req(user, 'GET', '/api/supplements/history', {
		query: { from: '2026-03-01', to: '2026-12-31' }
	});
});

scenario('foods behind ingredients over logs, sharing and deletes', async (t) => {
	const user = await t.user({ empty: true });
	const create = (name: string, ingredients: object[]) =>
		t.req(user, 'POST', '/api/supplements', {
			body: { name, scheduleRule: 'FREQ=DAILY', scheduleStartDate: '2026-01-01', ingredients }
		});
	const one = await create('Eins', [{ food: food('Magnesium', '400 mg'), servings: 2 }]);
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
	'stored schedules nobody can read',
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
		await insert('nothing', 'weekly', '', null);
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
