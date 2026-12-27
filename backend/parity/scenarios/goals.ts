import { scenario } from '../lib/scenario';

const URL = '/api/goals';
const goals = { calorieGoal: 2200, proteinGoal: 150, carbGoal: 230, fatGoal: 70, fiberGoal: 30 };

scenario('read, set and replace', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	await t.req(user, 'GET', URL);
	await t.req(empty, 'GET', URL, { as: 'session' });
	await t.req(empty, 'POST', URL, { body: goals });
	await t.req(empty, 'POST', URL, {
		body: {
			...goals,
			calorieGoal: '1999.555',
			proteinGoal: 0,
			sodiumGoal: 2300,
			sugarGoal: '50',
			targetWeightKg: 72.45,
			targetDate: '2026-12-31',
			userId: t.id('someone'),
			updatedAt: '2000-01-01T00:00:00Z',
			unknown: 1
		}
	});
	// Absent optional goals stay, null clears them.
	await t.req(empty, 'POST', URL, { body: goals });
	await t.req(empty, 'POST', URL, {
		body: { ...goals, sodiumGoal: null, sugarGoal: null, targetWeightKg: null, targetDate: null }
	});
	await t.req(empty, 'GET', URL);
	await t.req(null, 'GET', URL, { status: 401 });
	await t.req(null, 'POST', URL, { body: goals, status: 401 });
});

scenario('last write wins', async (t) => {
	const user = await t.user({ empty: true });
	const send = (calorieGoal: number, time?: string, status?: number) =>
		t.req(user, 'POST', URL, {
			body: { ...goals, calorieGoal },
			headers: time ? { 'x-client-edited-at': time } : {},
			status
		});
	await send(1000, '2026-03-01T10:00:00.123Z');
	await send(1000, '2026-03-01T10:00:00.123Z');
	await send(1, '2026-03-01T10:00:00.122Z', 409);
	await send(2, '2999-01-01T00:00:00Z');
	await send(3);
	await t.req(user, 'GET', URL);
});

scenario(
	'refused and impossible values',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			{},
			[],
			null,
			{ ...goals, calorieGoal: 0 },
			{ ...goals, proteinGoal: -1 },
			{ ...goals, carbGoal: 'x' },
			{ ...goals, fatGoal: null },
			{ ...goals, targetWeightKg: 501 },
			{ ...goals, targetWeightKg: 0 },
			{ ...goals, targetDate: '31.12.2026' }
		]) {
			await t.req(user, 'POST', URL, { body });
		}
		await t.req(user, 'POST', URL, { raw: 'no', status: 400 });
		await t.req(user, 'POST', URL, { body: { ...goals, targetDate: '2026-13-45' }, status: 500 });
		await t.req(user, 'POST', URL, { body: { ...goals, calorieGoal: 1e39 }, status: 500 });
	},
	{ refusals: true }
);
