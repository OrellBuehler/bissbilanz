import { scenario } from '../lib/scenario';

const URL = '/api/reminders';

scenario('create and read', async (t) => {
	const user = await t.user();
	const other = await t.user({ empty: true });
	await t.req(user, 'GET', URL);
	await t.req(other, 'GET', URL);
	const post = (body: unknown, headers?: Record<string, string>) =>
		t.req(user, 'POST', URL, { body, headers, status: 201 });
	const created = await post({ kind: 'weight', time: '00:00' });
	await post({ kind: 'weight', time: '23:59', weekdays: [], enabled: false });
	await post({ kind: 'meal', mealType: 'Zmittag', time: '12:00', weekdays: [6, 0, '3', 3, 6] });
	await post({ kind: 'sleep', mealType: null, time: '12:00', enabled: 'false' });
	await post(
		{ kind: 'weight', time: '08:00', enabled: 0, extra: true },
		{ 'x-client-edited-at': '2999-01-01T00:00:00Z' }
	);
	await t.req(user, 'GET', URL);
	const id = created.ref('reminder.id');
	await t.req(user, 'GET', `${URL}/${id}`);
	await t.req(other, 'GET', `${URL}/${id}`, { status: 404 });
	await t.req(user, 'GET', `${URL}/nope`, { status: 400 });
	await t.req(null, 'GET', URL, { status: 401 });
	await t.req(null, 'GET', `${URL}/${id}`, { status: 401 });
});

scenario('change and delete', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const created = await t.req(user, 'POST', URL, {
		body: { kind: 'meal', mealType: 'Lunch', time: '12:00' },
		status: 201
	});
	const id = created.ref('reminder.id');
	const patch = (body: unknown, status?: number) =>
		t.req(user, 'PATCH', `${URL}/${id}`, { body, status });
	await patch({});
	await patch({ mealType: 'Dinner', weekdays: [2, 1, 2] });
	await patch({ kind: 'weight' });
	await patch({ mealType: 'Dinner' }, 500);
	await patch({ kind: 'meal', mealType: 'Snacks', time: '15:00', enabled: false });
	await patch({ mealType: null }, 500);
	await patch({ enabled: 1 });
	await patch({ kind: 'sleep', mealType: null });
	await patch({ kind: 'meal' }, 400);
	await patch({ kind: 'weight', mealType: 'x' }, 400);
	await patch({ weekdays: [] }, 400);
	await patch({ weekdays: [7] }, 400);
	await patch({ time: '24:00' }, 400);
	await t.req(user, 'PATCH', `${URL}/${id}`, { raw: '{', status: 400 });
	await t.req(other, 'PATCH', `${URL}/${id}`, { body: {}, status: 404 });
	const old = { 'x-client-edited-at': '2026-01-01T00:00:00Z' };
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: {}, headers: old, status: 409 });
	await t.req(user, 'DELETE', `${URL}/${id}`, { headers: old, status: 409 });
	await t.req(other, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'GET', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`, { headers: old });
	await t.req(user, 'DELETE', `${URL}/nope`, { status: 400 });
	await t.req(null, 'DELETE', `${URL}/${id}`, { status: 401 });
	await t.req(null, 'PATCH', `${URL}/${id}`, { body: {}, status: 401 });
});

scenario(
	'refused input',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			null,
			[],
			{ kind: 'other', time: '12:00' },
			{ kind: 'meal', time: '12:00' },
			{ kind: 'meal', mealType: '', time: '12:00' },
			{ kind: 'weight', mealType: 'Lunch', time: '12:00' },
			{ kind: 'weight', time: '7:00' },
			{ kind: 'weight', time: '12:00', weekdays: [0, 1, 2, 3, 4, 5, 6, 0] }
		]) {
			await t.req(user, 'POST', URL, { body });
		}
		await t.req(user, 'POST', URL, { raw: '{', status: 400 });
		await t.req(null, 'POST', URL, { body: { kind: 'weight', time: '12:00' }, status: 401 });
	},
	{ refusals: true }
);
