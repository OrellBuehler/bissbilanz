import {
	exerciseDoc,
	fullSessionDoc,
	goalDoc,
	planDoc,
	sessionDoc,
	trainingId,
	trainingItem,
	trainingSet
} from '../../../tests/helpers/training';
import { scenario, type Scenario, type User } from '../lib/scenario';

const URL = '/api/training';
const OLD = { 'x-client-edited-at': '2026-01-01T00:00:00Z' };

const session = (more: Record<string, unknown> = {}) => ({
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 140,
	doc: fullSessionDoc(),
	...more
});
const BODIES: Record<string, Record<string, unknown>> = {
	sessions: session(),
	plans: { name: ' Ganzkörper 💪 ', archived: false, doc: planDoc() },
	goals: { startDate: '2026-03-02', endDate: '2026-05-31', mainGoal: 'muscle', doc: goalDoc() },
	exercises: { name: 'Eigene "Übung"', archived: true, doc: exerciseDoc() },
	measurements: { kind: 'knee_to_wall', date: '2026-03-02', side: 'left', value: 10.55 }
};
const KINDS = Object.keys(BODIES);

const put = (
	t: Scenario,
	user: User | null,
	kind: string,
	id: string,
	body: unknown,
	o: { status?: number; headers?: Record<string, string>; note?: string } = {}
) => t.req(user, 'PUT', `${URL}/${kind}/${id}`, { body, ...o });

scenario('every kind: write, retry, replace, list and delete', async (t) => {
	const user = await t.user();
	const other = await t.user({ empty: true });
	for (const kind of KINDS) {
		const id = t.id(kind);
		const body = BODIES[kind];
		await t.req(user, 'GET', `${URL}/${kind}`);
		await t.req(other, 'GET', `${URL}/${kind}`, { as: 'session' });
		await put(t, user, kind, id, body);
		await put(t, user, kind, id, body);
		await put(t, user, kind, id.toUpperCase(), { ...body, archived: undefined, side: null });
		await put(t, other, kind, id, body, { note: 'ids are unique per user' });
		await put(t, user, kind, id, body, { headers: OLD, status: 409, note: 'an old edit' });
		await put(t, user, kind, t.id(`offline-${kind}`), body, { headers: OLD });
		await put(t, user, kind, id, body, { headers: { 'x-client-edited-at': '2999-01-01' } });
		await t.req(user, 'GET', `${URL}/${kind}`);
		await t.req(user, 'DELETE', `${URL}/${kind}/${id}`, { headers: OLD, status: 409 });
		await t.req(user, 'DELETE', `${URL}/${kind}/${id}`);
		await t.req(user, 'DELETE', `${URL}/${kind}/${id}`, { status: 404 });
		await t.req(user, 'DELETE', `${URL}/${kind}/${id}`, { headers: OLD, status: 404 });
		await t.req(other, 'GET', `${URL}/${kind}`);
	}
});

scenario('refused requests', async (t) => {
	const user = await t.user({ empty: true });
	for (const kind of KINDS) {
		const id = t.id(kind);
		await t.req(null, 'GET', `${URL}/${kind}`, { status: 401 });
		await put(t, null, kind, id, BODIES[kind], { status: 401 });
		await t.req(null, 'DELETE', `${URL}/${kind}/${id}`, { status: 401 });
		await put(t, user, kind, 'nope', BODIES[kind], { status: 400 });
		await t.req(user, 'DELETE', `${URL}/${kind}/nope`, { status: 400 });
		await t.req(user, 'PUT', `${URL}/${kind}/${id}`, { raw: '{', status: 400 });
		for (const body of [{}, null, [], 'x', { ...BODIES[kind], doc: null }]) {
			await put(t, user, kind, id, body, { status: 400 });
		}
	}
	for (const [kind, more] of [
		['sessions', { date: '2026-02-30' }],
		['sessions', { startedAt: '2026-03-02 17:00' }],
		['sessions', { endedAt: '2026-03-02T16:59:59Z' }],
		['sessions', { netKcal: 1.5 }],
		['sessions', { doc: { ...sessionDoc(), activity: 'Trail Run' } }],
		['plans', { name: '   ' }],
		['plans', { name: 'x'.repeat(101) }],
		['goals', { startDate: '2026-03-03' }],
		['goals', { endDate: '2026-03-01' }],
		['goals', { mainGoal: 'fame' }],
		['exercises', { doc: { ...exerciseDoc(), contributions: { chest: 0.25 } } }],
		['measurements', { value: 200.1 }],
		['measurements', { side: 'both' }]
	] as const) {
		await put(t, user, kind, t.id(kind), { ...BODIES[kind], ...more }, { status: 400 });
	}
	await put(t, user, 'plans', t.id('nul'), { ...BODIES.plans, name: 'a\u0000b' }, { status: 500 });
});

scenario('what a workout keeps of a request', async (t) => {
	const user = await t.user({ empty: true });
	const id = t.id('workout');
	const twins = [trainingSet(trainingId(1)), trainingSet(trainingId(1))];
	for (const body of [
		session({ doc: sessionDoc() }),
		session({ endedAt: null, netKcal: null }),
		session({ endedAt: undefined, netKcal: undefined }),
		session({
			startedAt: '2026-03-02T23:30:00.1234567+13:45',
			endedAt: '2026-03-02T09:45:00.123Z'
		}),
		session({ date: '1999-12-31', extra: 1 }),
		session({ doc: { ...sessionDoc(), schemaVersion: 7, fromTomorrow: { a: 1 } } }),
		session({ doc: { ...sessionDoc(), planId: t.id('plan').toUpperCase(), notes: ' 😀\n"x" ' } }),
		session({
			doc: {
				activity: 'strength',
				items: [
					{
						id: trainingId(3),
						exerciseId: 'Bench-Press',
						name: ' Bank ',
						mode: 'reps',
						restSec: 90,
						sets: [{ id: trainingId(4), kind: 'work', status: 'open', actual: { kg: -0, reps: 0 } }]
					}
				]
			}
		})
	]) {
		await put(t, user, 'sessions', id, body);
		await t.req(user, 'GET', `${URL}/sessions`);
	}
	await put(
		t,
		user,
		'sessions',
		id,
		session({ doc: sessionDoc({ items: [trainingItem(trainingId(2), twins)] }) }),
		{ status: 400 }
	);
	const long = (note: string) =>
		session({
			doc: sessionDoc({
				items: Array.from({ length: 45 }, (_, i) => trainingItem(trainingId(100 + i), [], { note }))
			})
		});
	await put(t, user, 'sessions', id, long('ü'.repeat(900)));
	await t.req(user, 'GET', `${URL}/sessions`);
	await put(t, user, 'sessions', id, long('€'.repeat(1000)), { status: 400, note: 'over 128 KB' });
});

scenario('pages of workouts', async (t) => {
	const user = await t.user({ empty: true });
	const at = '2026-03-04T06:00:00.000Z';
	for (const [name, startedAt] of [
		['a', '2026-03-01T06:00:00.000Z'],
		['b', '2026-03-02T06:00:00.123Z'],
		['c', at],
		['d', at],
		['e', at],
		['f', '2026-03-05T06:00:00.000Z']
	]) {
		await put(
			t,
			user,
			'sessions',
			t.id(name),
			session({ date: startedAt.slice(0, 10), startedAt, endedAt: null, doc: sessionDoc() })
		);
	}
	const list = (query: Record<string, string>, status?: number) =>
		t.req(user, 'GET', `${URL}/sessions`, { query, status });
	let before = '';
	for (let page = 0; page < 4; page++) {
		const step = await list(before ? { limit: '2', before } : { limit: '2' });
		before = step.json.nextBefore ?? '';
	}
	await list({ limit: '6' });
	await list({ limit: '5' });
	await list({ from: '2026-03-02', to: '2026-03-04' });
	await list({ from: '2026-03-02', to: '2026-03-04', limit: '2' });
	await list({ before: '', limit: ' 3 ', unknown: 'x' });
	await list({ before: at });
	await list({ before: `${at}_${t.id('d').toUpperCase()}` });
	await list({ before: `${at}_${t.id('d')}_more` });
	await list({ before: '2026-03-04' });
	await list({ before: '2026' });
	for (const query of [
		{ from: '' },
		{ from: '2026-02-30' },
		{ to: 'x' },
		{ limit: '0' },
		{ limit: '201' },
		{ limit: '1.5' },
		{ limit: '' },
		{ limit: 'x' },
		{ before: 'x' },
		{ before: `${at}_` },
		{ before: `${at}_nope` },
		{ before: `_${t.id('d')}` },
		{ before: 'x'.repeat(101) }
	]) {
		await list(query, 400);
	}
	await list({ before: `${at}_${'-'.repeat(36)}` }, 500);
});

scenario('lists are sorted', async (t) => {
	const user = await t.user({ empty: true });
	const names = ['b', 'a', 'B', 'ä', 'Z', 'a', '10', '9'];
	for (const [i, name] of names.entries()) {
		for (const kind of ['plans', 'exercises']) {
			await put(t, user, kind, t.id(`${kind}-${i}`), {
				...BODIES[kind],
				name,
				archived: i % 2 > 0
			});
		}
		await put(t, user, 'measurements', t.id(`m-${i}`), {
			...BODIES.measurements,
			date: `2026-03-0${(i % 3) + 1}`,
			value: i / 3
		});
		await put(t, user, 'goals', t.id(`g-${i}`), {
			...BODIES.goals,
			startDate: i % 2 > 0 ? '2026-03-02' : '2026-03-09'
		});
	}
	for (const kind of KINDS) await t.req(user, 'GET', `${URL}/${kind}`);
});
