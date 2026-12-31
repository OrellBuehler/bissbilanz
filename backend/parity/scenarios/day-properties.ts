import { scenario } from '../lib/scenario';

const URL = '/api/day-properties';

scenario('read', async (t) => {
	const user = await t.user();
	const query = (q: Record<string, string>, status?: number) =>
		t.req(user, 'GET', URL, { query: q, status });
	await query({ date: '2026-03-10' });
	await query({ date: '2026-03-09' });
	await query({ startDate: '2026-01-01', endDate: '2026-12-31' });
	await query({ startDate: '2026-12-31', endDate: '2026-01-01' });
	await query({ startDate: '2026-01-01' }, 400);
	await query({ startDate: '2026-01-01', date: '2026-03-10' });
	await query({ startDate: 'x', endDate: '2026-01-01' }, 400);
	await query({ startDate: '2026-01-01', endDate: 'x' }, 400);
	await query({ date: '' }, 400);
	await query({ date: '10.03.2026' }, 400);
	await query({}, 400);
	await query({ date: '2026-02-30' }, 500);
	await query({ startDate: '2026-02-30', endDate: '2026-03-01' }, 500);
	await t.req(user, 'GET', `${URL}/2026-03-10`);
	await t.req(user, 'GET', `${URL}/2026-01-10`);
	await t.req(user, 'GET', `${URL}/today`, { status: 400 });
	await t.req(null, 'GET', URL, { query: { date: '2026-03-10' }, status: 401 });
	await t.req(null, 'GET', `${URL}/2026-03-10`, { status: 401 });
});

scenario('patch a day', async (t) => {
	const user = await t.user({ empty: true });
	const put = (body: Record<string, unknown>) =>
		t.req(user, 'PUT', URL, { body: { date: '2026-03-29', ...body } });
	await put({});
	await put({ isFastingDay: true });
	await put({ notes: '' });
	await put({ isFastingDay: false, waterMl: '1500' });
	await put({ notes: 'Sommerzeit 🌞', activityCalories: 420.0 });
	await put({ activityCaloriesSource: 'apple_health' });
	await put({ activityCalories: 100 });
	await put({ activityCalories: 100, activityCaloriesSource: 'health_connect' });
	await put({ activityCalories: null });
	await put({ activityCalories: 5, activityCaloriesSource: null });
	await put({ activityNote: 'Velo', waterMl: 0 });
	await put({ notes: null, waterMl: null, activityCalories: null, activityNote: null });
	await t.req(user, 'GET', URL, { query: { date: '2026-03-29' } });
	await put({ activityCaloriesSource: 'manual' });
	await put({ activityNote: 'x' });
});

scenario('patch by path', async (t) => {
	const user = await t.user();
	const url = `${URL}/2026-03-10`;
	await t.req(user, 'PUT', url, { body: { waterMl: 250, date: '1999-01-01' } });
	await t.req(user, 'PUT', url, { body: [1, 2] });
	await t.req(user, 'PUT', url, { body: 'text' });
	await t.req(user, 'PUT', url, { body: null });
	await t.req(user, 'PUT', url, { body: 7 });
	await t.req(user, 'PUT', url, { body: { waterMl: -1 }, status: 400 });
	await t.req(user, 'PUT', url, { raw: '{', status: 400 });
	await t.req(user, 'PUT', `${URL}/x`, { raw: '{', status: 400 });
	await t.req(user, 'PUT', `${URL}/2026-02-30`, { body: { waterMl: 1 }, status: 500 });
	await t.req(null, 'PUT', url, { body: {}, status: 401 });
});

scenario(
	'refused patches',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			[],
			null,
			{ date: '2026-3-1' },
			{ date: '2026-03-01', isFastingDay: 'yes' },
			{ date: '2026-03-01', notes: 'x'.repeat(2001) },
			{ date: '2026-03-01', waterMl: 20001 },
			{ date: '2026-03-01', waterMl: 1.5 },
			{ date: '2026-03-01', activityCalories: 'many' },
			{ date: '2026-03-01', activityCaloriesSource: 'garmin' },
			{ date: '2026-03-01', activityNote: '🚲'.repeat(101) }
		]) {
			await t.req(user, 'PUT', URL, { body });
		}
		await t.req(user, 'PUT', URL, { raw: '', status: 400 });
		await t.req(user, 'PUT', URL, { body: { date: '2026-02-30', waterMl: 1 }, status: 500 });
		await t.req(null, 'PUT', URL, { body: { date: '2026-03-01' }, status: 401 });
	},
	{ refusals: true }
);

scenario('conflicts and deletes', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user();
	const headers = (at: string) => ({ 'x-client-edited-at': at });
	const body = { date: '2026-03-10', notes: 'a' };
	const query = { date: '2026-03-10' };
	await t.req(user, 'PUT', URL, { body, headers: headers('2026-03-10T10:00:00Z') });
	await t.req(user, 'PUT', URL, { body, headers: headers('2026-03-10T09:00:00Z'), status: 409 });
	await t.req(user, 'PUT', `${URL}/2026-03-10`, {
		body: { notes: 'b' },
		headers: headers('2026-03-10T09:00:00Z'),
		status: 409
	});
	await t.req(user, 'PUT', `${URL}/2026-03-11`, {
		body: {},
		headers: headers('2026-03-11T09:00:00Z')
	});
	await t.req(user, 'DELETE', URL, {
		query,
		headers: headers('2026-03-10T09:00:00Z'),
		status: 409
	});
	await t.req(user, 'DELETE', `${URL}/2026-03-10`, {
		headers: headers('2026-03-10T09:00:00Z'),
		status: 409
	});
	await t.req(other, 'DELETE', URL, { query });
	await t.req(user, 'DELETE', URL, { query, headers: headers('2026-03-10T10:00:00Z') });
	await t.req(user, 'DELETE', URL, { query });
	await t.req(user, 'DELETE', URL, { query, headers: headers('2026-03-10T10:00:00Z') });
	await t.req(user, 'PUT', URL, { body });
	await t.req(user, 'DELETE', `${URL}/2026-03-10`);
	await t.req(user, 'DELETE', `${URL}/2026-03-10`);
	await t.req(user, 'DELETE', URL, { status: 400 });
	await t.req(user, 'DELETE', URL, { query: { date: 'x' }, status: 400 });
	await t.req(user, 'DELETE', `${URL}/x`, { status: 400 });
	await t.req(user, 'DELETE', URL, { query: { date: '2026-02-30' }, status: 500 });
	await t.req(user, 'DELETE', URL, {
		query: { date: '2026-02-30' },
		headers: headers('2026-03-10T10:00:00Z'),
		status: 500
	});
	await t.req(null, 'DELETE', URL, { query, status: 401 });
	await t.req(null, 'DELETE', `${URL}/2026-03-10`, { status: 401 });
});
