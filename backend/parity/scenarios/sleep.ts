import { scenario } from '../lib/scenario';

const URL = '/api/sleep';
const night = { entryDate: '2026-03-29', durationMinutes: 455, quality: 7.5 };

scenario('list', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	await t.req(user, 'GET', URL);
	await t.req(empty, 'GET', URL, { as: 'session' });
	await t.req(user, 'GET', URL, { query: { from: '2026-03-01', to: '2026-03-31' } });
	await t.req(user, 'GET', URL, { query: { from: '2026-03-10', to: '2026-03-10' } });
	await t.req(user, 'GET', URL, { query: { from: '2026-03-01' } });
	await t.req(user, 'GET', URL, { query: { from: 'x', to: '2026-03-01' }, status: 400 });
	await t.req(user, 'GET', URL, { query: { from: '2026-03-01', to: 'x' }, status: 400 });
	await t.req(user, 'GET', URL, { query: { from: '2026-02-30', to: '2026-03-01' }, status: 500 });
	await t.sql(
		`insert into sleep_entries (user_id, entry_date, duration_minutes, quality, logged_at)
		 select $1, date '2025-01-01' + n, n + 1, 5, '2026-01-01T00:00:00Z' from generate_series(0, 104) n`,
		[empty.id]
	);
	await t.req(empty, 'GET', URL);
	await t.req(null, 'GET', URL, { status: 401 });
});

scenario('log, change and delete', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const created = await t.req(user, 'POST', URL, { body: night, status: 201 });
	const id = created.ref('entry.id');
	await t.req(user, 'POST', URL, { body: night, status: 409, note: 'twice the same night' });
	await t.req(user, 'POST', URL, {
		body: {
			entryDate: '2026-10-25',
			durationMinutes: '480',
			quality: '10',
			bedtime: '2026-10-24T23:30:00+02:00',
			wakeTime: '2026-10-25T06:30:00+01:00',
			wakeUps: '2',
			notes: 'Träume 🛌',
			source: 'ignored'
		},
		status: 201
	});
	await t.req(user, 'POST', URL, {
		body: {
			...night,
			entryDate: '2026-03-27',
			bedtime: null,
			wakeTime: null,
			wakeUps: null,
			notes: null
		},
		headers: { 'x-client-edited-at': '2999-01-01T00:00:00Z' },
		status: 201
	});
	const patch = (body: unknown) => t.req(user, 'PATCH', `${URL}/${id}`, { body });
	await patch({});
	await t.req(user, 'PATCH', `${URL}/${id}`, {
		body: { bedtime: '2026-03-28T23:00Z' },
		status: 400,
		note: 'a time without seconds'
	});
	await patch({ bedtime: '2026-03-28T23:00:00Z', wakeTime: '2026-03-29T07:00:00.5+02:00' });
	await patch({ wakeUps: 3, notes: 'x', quality: 1.25, durationMinutes: 1440 });
	await patch({ bedtime: null, wakeTime: null, wakeUps: null, notes: null });
	await patch({ entryDate: '2026-03-28' });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { entryDate: '2026-10-25' }, status: 409 });
	await t.req(other, 'PATCH', `${URL}/${id}`, { body: { quality: 2 }, status: 404 });
	const old = { 'x-client-edited-at': '2026-01-01T00:00:00Z' };
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { quality: 2 }, headers: old, status: 409 });
	await t.req(user, 'DELETE', `${URL}/${id}`, { headers: old, status: 409 });
	await t.req(other, 'DELETE', `${URL}/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `${URL}/nope`, { status: 400 });
	await t.req(null, 'DELETE', `${URL}/${id}`, { status: 401 });
	await t.req(null, 'PATCH', `${URL}/${id}`, { body: {}, status: 401 });
	await t.req(user, 'PATCH', `${URL}/${id}`, { raw: '{', status: 400 });
});

scenario(
	'refused input',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			null,
			[],
			{ ...night, durationMinutes: 0 },
			{ ...night, durationMinutes: 1441 },
			{ ...night, durationMinutes: 1.5 },
			{ ...night, quality: 0.5 },
			{ ...night, quality: 11 },
			{ ...night, entryDate: '29.03.2026' },
			{ ...night, bedtime: '2026-03-28 23:00' },
			{ ...night, wakeUps: -1 },
			{ ...night, notes: 'x'.repeat(2001) }
		]) {
			await t.req(user, 'POST', URL, { body });
		}
		await t.req(user, 'POST', URL, { raw: '', status: 400 });
		await t.req(user, 'POST', URL, { body: { ...night, entryDate: '2026-02-30' }, status: 500 });
		await t.req(user, 'POST', URL, { body: { ...night, wakeUps: 1e12 }, status: 500 });
		await t.req(null, 'POST', URL, { body: night, status: 401 });
		await t.req(user, 'PATCH', `${URL}/${t.id('any')}`, { body: { quality: 0 } });
	},
	{ refusals: true }
);
