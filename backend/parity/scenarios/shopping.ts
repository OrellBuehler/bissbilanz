import { scenario } from '../lib/scenario';

const at = (time: string) => ({ 'x-client-edited-at': time });
const use = { date: '2026-03-03', mealType: 'Dinner', name: null, amount: 150.55, count: null };

scenario('the list', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/shopping');
	await t.req(user, 'GET', '/api/shopping', { as: 'session' });
	await t.req(empty, 'GET', '/api/shopping');
	await t.req(null, 'GET', '/api/shopping', { status: 401 });
});

scenario('create, replace and update items', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const post = (body: unknown, status = 201, headers?: Record<string, string>, who = user) =>
		t.req(who, 'POST', '/api/shopping/items', { body, status, headers });
	const id = t.id('item');
	const path = `/api/shopping/items/${id}`;
	const patch = (body: unknown, status?: number, headers?: Record<string, string>, who = user) =>
		t.req(who, 'PATCH', path, { body, status, headers });

	await post({ name: ' Äpfel 🍎 ', key: 'äpfel', category: 'produce' });
	await post({
		id,
		name: 'Mehl',
		key: 'mehl',
		amount: 500.123456789,
		unit: 'g',
		count: 0.1,
		category: 'pantry',
		fromPlan: true,
		uses: [
			{ ...use, extra: 1 },
			{ ...use, name: 'Zopf', amount: null, count: 2 }
		],
		checked: true
	});
	await post({ id, name: 'Mehl', key: 'mehl', category: 'pantry', amount: null, unit: null });
	await post({ id, name: 'taken', key: 'x', category: 'other' }, 404, undefined, other);
	await post(
		{ id, name: 'taken', key: 'x', category: 'other' },
		409,
		at('2099-01-01T00:00:00Z'),
		other
	);
	await post({ id, name: 'old', key: 'x', category: 'other' }, 409, at('2020-01-01T00:00:00Z'));
	await post({ id, name: 'new', key: 'x', category: 'other' }, 201, at('2099-01-01T00:00:00Z'));
	await post(
		{ id: t.id('dated'), name: 'd', key: 'd', category: 'other' },
		201,
		at('2026-01-02T03:04:05Z')
	);

	await patch({ checked: true });
	await patch({ name: 'Ruchmehl', amount: 250, unit: 'ml', count: 3, uses: [use], fromPlan: true });
	await patch({ amount: null, unit: null, count: null, uses: [] });
	await patch({});
	await patch({ unknown: 1 });
	await patch({ checked: false }, 409, at('2020-01-01T00:00:00Z'));
	await patch({ checked: false }, 200, at('2099-01-01T00:00:00Z'));
	await patch({ checked: true }, 404, undefined, other);
	await patch({ checked: true }, 409, at('2099-01-01T00:00:00Z'), other);
	await t.req(user, 'GET', '/api/shopping');

	await t.req(other, 'DELETE', path, { status: 404 });
	await t.req(user, 'DELETE', path, { headers: at('2020-01-01T00:00:00Z'), status: 409 });
	await t.req(user, 'DELETE', path);
	await t.req(user, 'DELETE', path, { headers: at('2099-01-01T00:00:00Z'), status: 404 });
	await t.req(user, 'DELETE', '/api/shopping/items/x', { status: 400 });
	await t.req(null, 'DELETE', path, { status: 401 });
	await t.req(user, 'GET', '/api/shopping');
});

scenario(
	'refused items',
	async (t) => {
		const user = await t.user();
		const item = { name: 'x', key: 'x', category: 'other' };
		const path = `/api/shopping/items/${user.ids.shoppingOwn}`;
		for (const body of [
			null,
			[],
			'x',
			{},
			{ ...item, id: 'x' },
			{ ...item, name: ' ' },
			{ ...item, name: 'x'.repeat(201) },
			{ ...item, key: '' },
			{ ...item, category: 'x'.repeat(101) },
			{ ...item, amount: 0 },
			{ ...item, amount: 1000001 },
			{ ...item, unit: 'kg' },
			{ ...item, count: -1 },
			{ ...item, fromPlan: null },
			{ ...item, uses: {} },
			{ ...item, uses: [{}] },
			{ ...item, uses: [{ ...use, date: '2026-02-30', mealType: '', amount: 0 }] },
			{ ...item, uses: Array(201).fill(use) },
			{ ...item, checked: 'yes' }
		]) {
			await t.req(user, 'POST', '/api/shopping/items', { body, status: 400 });
			await t.req(user, 'PATCH', path, { body });
		}
		await t.req(user, 'POST', '/api/shopping/items', {
			body: { ...item, name: 'a\u0000b' },
			status: 500
		});
		await t.req(user, 'POST', '/api/shopping/items', { raw: '{', status: 400 });
		await t.req(user, 'PATCH', path, { raw: '', status: 400 });
		await t.req(user, 'PATCH', '/api/shopping/items/x', { body: {}, status: 400 });
		await t.req(null, 'POST', '/api/shopping/items', { body: item, status: 401 });
		await t.req(null, 'PATCH', path, { body: {}, status: 401 });
	},
	{ refusals: true }
);

scenario('what the list remembers', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const put = (body: unknown, status = 200, headers?: Record<string, string>, who = user) =>
		t.req(who, 'PUT', '/api/shopping/prefs', { body, status, headers });
	const key = 'name:ruchmehl';
	await put({ key });
	await put({ key, name: ' Mehl ', category: 'pantry', pantry: true });
	await put({ key, category: 'bakery' });
	await put({ key, name: null, pantry: null });
	await put({ key }, 409, at('2020-01-01T00:00:00Z'));
	await put({ key, pantry: false }, 200, at('2099-01-01T00:00:00Z'));
	await put({ key: 'brand:every', category: 'order:every' }, 200, at('2026-01-02T03:04:05Z'));
	await put({ key, category: 'drinks' }, 200, undefined, other);
	await t.req(user, 'GET', '/api/shopping');
	for (const body of [
		null,
		{},
		{ key: 'name:' },
		{ key: 'name: x' },
		{ key: 'label:xx' },
		{ key: `name:${'x'.repeat(206)}` },
		{ key, name: '' },
		{ key, category: 'x'.repeat(101) },
		{ key, pantry: 'yes' }
	]) {
		await put(body, 400);
	}
	await put({ key: 'name:a\u0000b' }, 500);
	await t.req(user, 'PUT', '/api/shopping/prefs', { raw: '{', status: 400 });
	await put({ key }, 401, undefined, null as never);
});
