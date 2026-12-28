import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-02';
const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('body: sleep', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	await client.call('get_sleep');
	await bare.call('get_sleep', {});
	await client.call('get_sleep', { from: '2026-01-01', to: DAY });
	await client.call('get_sleep', { from: '2026-01-01', to: DAY, limit: 1 });
	await client.call('get_sleep', { from: '2026-01-01' });
	await client.call('get_sleep', { to: DAY, from: '' });
	await client.call('get_sleep', { from: 'x', to: DAY });
	await bare.call('get_sleep', { from: '2026-01-01', to: DAY });
	await bare.call('list_fasts');
	await bare.call('list_reminders');
	await bare.call('list_supplements');
	const made = await client.call('log_sleep', { durationMinutes: 450, quality: 7.5 });
	await client.call('log_sleep', {
		durationMinutes: 400,
		quality: 1,
		date: '2026-04-01',
		bedtime: '2026-03-31T23:00:00+02:00',
		wakeTime: '2026-04-01T06:30:00.123Z',
		wakeUps: 0,
		notes: 'unruhig 😴'
	});
	await client.call('log_sleep', {
		durationMinutes: 400,
		quality: 5,
		bedtime: null,
		wakeUps: null,
		notes: null
	});
	await client.call('log_sleep', { durationMinutes: 400, quality: 5, date: 'x' });
	await client.call('log_sleep', { durationMinutes: 0, quality: 5 });
	const id = made.ref('entryId');
	await client.call('update_sleep', { id });
	await client.call('update_sleep', { id, quality: 9, bedtime: '2026-03-31T22:00:00Z' });
	await client.call('update_sleep', { id, bedtime: null, notes: null, wakeUps: 3 });
	await client.call('update_sleep', { id, entryDate: 'x' });
	await client.call('update_sleep', { id: NOBODY, quality: 2 });
	await client.call('update_sleep', { id: other.ids.sleepFull, quality: 2 });
	await client.call('delete_sleep', { id });
	await client.call('delete_sleep', { id });
	await client.call('delete_sleep', { id: other.ids.sleepFull });
	await client.call('delete_sleep', { id: ids.sleepMin });
	await client.call('get_sleep');
});

scenario('body: fasting', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const { ids } = user;
	await client.call('list_fasts');
	await client.call('list_fasts', { limit: 1 });
	await client.call('list_fasts', {
		from: '2026-02-21T00:00:00Z',
		to: '2026-03-02T00:00:00+01:00'
	});
	const fast = (startedAt: string, endedAt: string, targetHours = 16) => ({
		startedAt,
		endedAt,
		targetHours
	});
	const made = await client.call('log_fast', fast('2026-04-01T18:00:00Z', '2026-04-02T10:00:00Z'));
	await client.call('log_fast', fast('2026-04-01T18:00:00Z', '2026-04-02T10:00:00Z'));
	await client.call('log_fast', fast('2026-04-02T09:59:00Z', '2026-04-02T12:00:00Z'));
	await client.call('log_fast', fast('2026-04-02T10:00:00Z', '2026-04-02T12:00:29.500Z', 2));
	await client.call('log_fast', fast('2026-04-03T10:00:00Z', '2026-04-03T10:00:00Z'));
	await client.call('log_fast', fast('2026-04-04T10:00:00Z', '2026-04-03T10:00:00Z'));
	await client.call('log_fast', fast('2026-04-03T10:00:00Z', '2099-04-03T10:00:00Z'));
	await client.call('log_fast', fast('2026-04-03T10:00:00Z', '2026-04-20T10:00:00Z'));
	await client.call('log_fast', fast('2026-05-01T10:00:00Z', '2026-05-15T10:00:00Z', 168));
	await client.call('log_fast', fast('2026-06-01T10:00:00Z', '2026-06-02T10:00:00Z', 1.5));
	const fastId = made.ref('fastId');
	await client.call('update_fast', { fastId });
	await client.call('update_fast', { fastId, targetHours: 18 });
	await client.call('update_fast', { fastId, startedAt: '2026-04-01T20:00:00Z' });
	await client.call('update_fast', { fastId, endedAt: '2026-04-02T08:00:00Z' });
	await client.call('update_fast', { fastId, endedAt: '2026-03-02T08:00:00Z' });
	await client.call('update_fast', {
		fastId,
		startedAt: '2026-03-02T00:00:00Z',
		endedAt: '2026-03-02T11:00:00Z'
	});
	await client.call('update_fast', { fastId: NOBODY, targetHours: 18 });
	await client.call('update_fast', { fastId: NOBODY, endedAt: '2026-04-02T08:00:00Z' });
	await client.call('update_fast', { fastId: other.ids.fastShort, targetHours: 18 });
	await client.call('delete_fast', { fastId });
	await client.call('delete_fast', { fastId });
	await client.call('delete_fast', { fastId: other.ids.fastShort });
	await client.call('delete_fast', { fastId: ids.fastMax });
	await client.call('list_fasts', { limit: 500 });
});
