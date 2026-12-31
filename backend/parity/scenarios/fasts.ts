import { scenario } from '../lib/scenario';

const URL = '/api/fasts';
const night = {
	startedAt: '2026-03-28T19:30:00+01:00',
	endedAt: '2026-03-29T12:00:00+02:00',
	targetHours: 16
};

scenario('list', async (t) => {
	const user = await t.user();
	for (let i = 1; i <= 3; i++) {
		await t.req(user, 'POST', URL, {
			body: {
				...night,
				startedAt: `2026-04-0${i}T20:00:00Z`,
				endedAt: `2026-04-0${i + 1}T12:00:00Z`
			},
			status: 201
		});
	}
	const list = (query: Record<string, string>, status?: number) =>
		t.req(user, 'GET', URL, { query, status });
	await list({});
	await list({ from: '2026-04-02T20:00:00Z' });
	await list({ to: '2026-04-02T20:00:00Z' });
	await list({ from: '2026-04-02', to: '2026-04-03', limit: '1' });
	await list({ from: '', to: '', limit: '' });
	await list({ limit: '0' });
	await list({ limit: '-5' });
	await list({ limit: '1e9' });
	await list({ limit: ' 2 ' });
	await list({ limit: '0x2' });
	await list({ limit: 'Infinity' });
	await list({ limit: 'two' });
	// JavaScript reads a bare number as a month or a year.
	for (const from of ['0', '2', '32', '99', '2027', '-5', '1.05', '80.4', '1234.5'])
		await list({ from });
	await list({ to: '12' });
	await list({ to: '13' }, 500);
	await list({ limit: '2.5' }, 500);
	await list({ from: 'yesterday' }, 500);
	await list({ to: '2026-13-01' }, 500);
	await t.req(null, 'GET', URL, { status: 401 });
});

scenario('upload, retry, change and delete', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const id = t.id('fast');
	const post = (body: Record<string, unknown>) => t.req(user, 'POST', URL, { body, status: 201 });
	await post(night);
	await post({ id, ...night });
	await post({ id, ...night });
	await post({ id: id.toUpperCase(), ...night, targetHours: '18' });
	await t.req(other, 'POST', URL, { body: { id, ...night }, status: 404 });
	await t.req(other, 'POST', URL, {
		body: { id, ...night },
		headers: { 'x-client-edited-at': '2999-01-01T00:00:00Z' },
		status: 409
	});
	const change = (body: unknown) => t.req(user, 'PATCH', `${URL}/${id}`, { body });
	// The order of the two times is judged even when one is no ISO instant.
	for (const startedAt of ['0.5', '1234.5', 'x']) {
		await t.req(user, 'PATCH', `${URL}/${id}`, {
			body: { startedAt, endedAt: '2026-03-11T00:00:00Z' },
			status: 400
		});
	}
	await change({});
	await change({ targetHours: 20 });
	await t.req(user, 'PATCH', `${URL}/${id}`, {
		body: { startedAt: '2026-03-28T20:00Z' },
		status: 400,
		note: 'a time without seconds'
	});
	await change({ startedAt: '2026-03-28T23:00:00-09:30' });
	await change({
		startedAt: '2026-10-24T18:00:00.1234567+02:00',
		endedAt: '2026-10-25T02:30:00+01:00'
	});
	await t.req(user, 'PATCH', `${URL}/${id}`, {
		body: { endedAt: '2020-01-01T00:00:00Z' },
		status: 500,
		note: 'ends before the stored start'
	});
	await t.req(user, 'GET', URL);
	await t.req(other, 'PATCH', `${URL}/${id}`, { body: { targetHours: 1 }, status: 404 });
	const old = { 'x-client-edited-at': '2026-01-01T00:00:00Z' };
	await t.req(user, 'PATCH', `${URL}/${id}`, {
		body: { targetHours: 1 },
		headers: old,
		status: 409
	});
	await t.req(user, 'POST', URL, { body: { id, ...night }, headers: old, status: 409 });
	await t.req(user, 'POST', URL, {
		body: { ...night, id: t.id('offline') },
		headers: old,
		status: 201
	});
	await t.req(user, 'DELETE', `${URL}/${id}`, { headers: old, status: 409 });
	await t.req(other, 'DELETE', `${URL}/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `${URL}/${id}`, { headers: old, status: 404 });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: {}, status: 404 });
	await t.req(user, 'PATCH', `${URL}/nope`, { body: {}, status: 400 });
	await t.req(user, 'PATCH', `${URL}/${id}`, { raw: '{', status: 400 });
	await t.req(null, 'PATCH', `${URL}/${id}`, { body: {}, status: 401 });
	await t.req(null, 'DELETE', `${URL}/${id}`, { status: 401 });
});

scenario(
	'refused input',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			null,
			[],
			{ ...night, id: 'x' },
			{ ...night, startedAt: '2026-03-28T19:30:00' },
			{ ...night, startedAt: '2026-02-30T19:30:00Z' },
			{ ...night, endedAt: night.startedAt },
			{ ...night, endedAt: '2026-01-01T00:00:00Z' },
			{ ...night, targetHours: 0 },
			{ ...night, targetHours: 169 },
			{ ...night, targetHours: 16.5 }
		]) {
			await t.req(user, 'POST', URL, { body });
		}
		await t.req(user, 'POST', URL, { raw: '{', status: 400 });
		await t.req(null, 'POST', URL, { body: night, status: 401 });
		for (const body of [
			[],
			{ startedAt: 'x' },
			{ targetHours: 0 },
			{ startedAt: night.endedAt, endedAt: night.startedAt }
		]) {
			await t.req(user, 'PATCH', `${URL}/${t.id('any')}`, { body });
		}
	},
	{ refusals: true }
);
