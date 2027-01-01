import { scenario } from '../lib/scenario';

scenario('list, latest and range', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	for (const who of [user, empty]) {
		await t.req(who, 'GET', '/api/weight');
		await t.req(who, 'GET', '/api/weight/latest');
		await t.req(who, 'GET', '/api/weight', { query: { from: '2026-03-01', to: '2026-03-31' } });
		await t.req(who, 'GET', '/api/weight', { query: { limit: 1 } });
	}
	await t.req(user, 'GET', '/api/weight', { as: 'session' });
	await t.req(user, 'GET', '/api/weight', { query: { limit: 'abc' } });
	await t.req(user, 'GET', '/api/weight', { query: { from: '2026-3-1', to: 'x' }, status: 400 });
	await t.req(null, 'GET', '/api/weight', { status: 401 });
	await t.req(null, 'GET', '/api/weight/latest', { status: 401 });
});

scenario('create, update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const created = await t.req(user, 'POST', '/api/weight', {
		body: { weightKg: 81.45, entryDate: '2026-04-01', notes: 'nach dem Zmorge 🥐' }
	});
	const id = created.ref('entry.id');
	await t.req(user, 'PATCH', `/api/weight/${id}`, { body: { weightKg: '80.123456789' } });
	await t.req(user, 'PATCH', `/api/weight/${id}`, { body: { notes: null } });
	await t.req(user, 'PATCH', `/api/weight/${id}`, { body: {} });
	await t.req(other, 'PATCH', `/api/weight/${id}`, {
		body: { weightKg: 70 },
		status: 404,
		note: 'not the owner'
	});
	await t.req(user, 'PATCH', `/api/weight/${id}`, {
		body: { weightKg: 70 },
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409,
		note: 'older than the stored edit'
	});
	await t.req(user, 'PATCH', '/api/weight/not-a-uuid', { body: { weightKg: 70 }, status: 400 });
	await t.req(user, 'PATCH', `/api/weight/${t.id('missing')}`, {
		body: { weightKg: 70 },
		status: 404
	});
	await t.req(other, 'DELETE', `/api/weight/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `/api/weight/${id}`, {
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409,
		note: 'older than the stored edit'
	});
	await t.req(user, 'DELETE', `/api/weight/${id}`);
	await t.req(user, 'DELETE', `/api/weight/${id}`, { status: 404 });
	await t.req(null, 'DELETE', `/api/weight/${id}`, { status: 401 });
	await t.req(null, 'PATCH', `/api/weight/${id}`, { body: {}, status: 401 });
});

scenario(
	'refused input',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			[],
			null,
			'x',
			{ weightKg: 0, entryDate: '2026-04-01' },
			{ weightKg: -1, entryDate: '2026-04-01' },
			{ weightKg: 'abc', entryDate: '2026-02-30' },
			{ weightKg: 1e39, entryDate: '2026-04-01' },
			{ weightKg: 80, entryDate: '01.04.2026' },
			{ weightKg: 80, entryDate: '2026-04-01', notes: 'x'.repeat(5000) },
			{ weightKg: 80, entryDate: '2026-04-01', notes: 5 },
			{ weightKg: true, entryDate: '2026-04-01', unknown: 1 }
		]) {
			await t.req(user, 'POST', '/api/weight', { body });
		}
		await t.req(user, 'POST', '/api/weight', {
			raw: '{"weightKg":',
			headers: { 'content-type': 'application/json' }
		});
		await t.req(user, 'POST', '/api/weight', { raw: '' });
		await t.req(null, 'POST', '/api/weight', { body: { weightKg: 80, entryDate: '2026-04-01' } });
	},
	{ refusals: true }
);
