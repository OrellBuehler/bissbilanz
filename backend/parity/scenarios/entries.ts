import { scenario, type Answer } from '../lib/scenario';

const DAY = '2026-03-02';
const base = { mealType: 'lunch', servings: 1.5, date: '2026-04-01' };

// Neither a day nor its copy has an order, so it is each side's plan that decides.
const inAnyOrder = (ts: Answer, go: Answer) => {
	const justNow = (time: unknown) =>
		typeof time === 'string' && Math.abs(Date.parse(time) - Date.now()) < 600_000;
	const rows = (answer: Answer) =>
		answer.json.entries
			.map(({ id, createdAt, updatedAt, ...row }: Record<string, unknown>) =>
				JSON.stringify({ ...row, eatenAt: justNow(row.eatenAt) ? 'now' : row.eatenAt })
			)
			.sort()
			.join('\n');
	return rows(ts) === rows(go) ? [] : [`entries differ\n${rows(ts)}\n---\n${rows(go)}`];
};

scenario('entries: a day and a range', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	for (const who of [user, empty]) {
		for (const date of [DAY, '2026-03-01', '2026-03-03']) {
			await t.req(who, 'GET', '/api/entries', { query: { date } });
		}
		await t.req(who, 'GET', '/api/entries/range', {
			query: { startDate: '2026-02-01', endDate: '2026-04-30' }
		});
	}
	await t.req(user, 'GET', '/api/entries', { query: { date: DAY, limit: 3, offset: 2 } });
	await t.req(user, 'GET', '/api/entries', { query: { date: DAY, limit: 200, offset: 100 } });
	await t.req(user, 'GET', '/api/entries', { query: { date: '1500-01-01' }, as: 'session' });
	await t.req(user, 'GET', '/api/entries', { status: 400 });
	await t.req(user, 'GET', '/api/entries', { query: { date: '2026-3-2' }, status: 400 });
	await t.req(user, 'GET', '/api/entries', { query: { date: '2026-13-45' }, status: 500 });
	await t.req(user, 'GET', '/api/entries', { query: { date: DAY, limit: 201 }, status: 400 });
	await t.req(user, 'GET', '/api/entries', { query: { date: DAY, offset: 'a' }, status: 400 });
	await t.req(null, 'GET', '/api/entries', { query: { date: DAY }, status: 401 });
	const range = (startDate: string, endDate: string, status?: number) =>
		t.req(user, 'GET', '/api/entries/range', { query: { startDate, endDate }, status });
	await range(DAY, DAY);
	await range('2025-03-02', '2026-03-03');
	await range('2025-03-02', '2026-03-04', 400);
	await range('2026-03-03', '2026-03-02', 400);
	await range('', '2026-03-02', 400);
	await range('x', '2026-03-02', 400);
	await range('2026-03-02', 'x', 400);
	await range('2026-13-01', '2026-03-02', 500);
	await range('2026-02-30', '2026-03-02', 500);
	await range('2020-02-30', '2026-03-02', 400);
});

scenario('entries: create', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const post = (body: unknown, extra: Record<string, unknown> = {}) =>
		t.req(user, 'POST', '/api/entries', { body, ...extra });
	await post({ ...base, foodId: ids.foodFull, notes: 'mit Honig 🍯' });
	await post({ ...base, recipeId: ids.recipeFull, mealType: 'Brunch', servings: '0.333' });
	await post({ ...base, quickCalories: 250.55, mealType: 'SNACKS' });
	await post({
		...base,
		mealType: 'Nachmittagsjause 🍵',
		quickName: 'Kuchen',
		quickCalories: 300,
		quickProtein: 4.44,
		quickCarbs: 40.05,
		quickFat: null,
		quickFiber: 0,
		quickNutrients: { sugar: 12.345, sodium: '5', vitaminC: 0 },
		eatenAt: '2026-04-01T23:30:00.123456+02:00'
	});
	await post({ ...base, quickCalories: 1, quickNutrients: {} });
	await post({ ...base, foodId: ids.foodFull, recipeId: ids.recipeFull, quickName: '' });
	await post(
		{ ...base, foodId: ids.foodFull.toUpperCase() },
		{ headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' } }
	);
	await post({ ...base, foodId: ids.foodVitaminD, eatenAt: '2026-04-01T08:00:00Z' });
	await t.req(user, 'GET', '/api/entries', {
		query: { date: '2026-04-01' },
		compare: inAnyOrder
	});
	await t.req(user, 'GET', '/api/entries/range', {
		query: { startDate: '2026-04-01', endDate: '2026-04-01' },
		compare: inAnyOrder
	});
	await post({ ...base, mealType: 'Elevenses', foodId: ids.foodFull }, { status: 400 });
	await post({ ...base, mealType: 'brunch', foodId: ids.foodFull }, { status: 400 });
	await post({ ...base, foodId: other.ids.foodFull }, { status: 404 });
	await post({ ...base, recipeId: other.ids.recipeFull }, { status: 404 });
	await post({ ...base, foodId: t.id('none') }, { status: 404 });
	for (const body of [
		{},
		base,
		{ ...base, quickCalories: 0 },
		{ ...base, quickCalories: null },
		{ ...base, foodId: 'x' },
		{ ...base, foodId: ids.foodFull, servings: 0 },
		{ ...base, foodId: ids.foodFull, date: '2026-02-30' },
		{ ...base, foodId: ids.foodFull, date: '1899-12-31' },
		{ ...base, foodId: ids.foodFull, eatenAt: '2026-04-01T08:00:00' },
		{ ...base, quickCalories: 1, quickNutrients: { nope: 1 } },
		{ ...base, quickCalories: 1, quickNutrients: { sugar: -1 } },
		{ ...base, quickCalories: 1, plannedMealId: 'x' }
	]) {
		await post(body, { status: 400 });
	}
	await post({ ...base, foodId: ids.foodFull, servings: 1e39 }, { status: 500 });
	await post({ ...base, quickCalories: 1, notes: 'a\u0000' }, { status: 500 });
	await t.req(user, 'POST', '/api/entries', { raw: '[', status: 400 });
	await t.req(null, 'POST', '/api/entries', { body: base, status: 401 });
});

scenario('entries: planned meals are logged once', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const planned = await t.sql(
		`SELECT id FROM planned_meals WHERE user_id = $1 ORDER BY date, created_at, id`,
		[user.id]
	);
	const mine = (planned.ts as { id: string }[]).map((row) => row.id);
	t.same(
		'planned',
		mine,
		(planned.go as { id: string }[]).map((row) => row.id)
	);
	const post = (plannedMealId: unknown) =>
		t.req(user, 'POST', '/api/entries', {
			body: { ...base, foodId: ids.foodFull, plannedMealId }
		});
	for (const id of mine) {
		await post(id);
		await post(id);
	}
	const theirs = await t.sql(`SELECT id FROM planned_meals WHERE user_id = $1 LIMIT 1`, [other.id]);
	await post((theirs.ts as { id: string }[])[0].id);
	await post(t.id('gone'));
	await post(null);
	await t.req(user, 'GET', '/api/entries', {
		query: { date: '2026-04-01' },
		compare: inAnyOrder
	});
});

scenario('entries: update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const created = await t.req(user, 'POST', '/api/entries', {
		body: { ...base, foodId: ids.foodFull, notes: 'bleibt', eatenAt: '2026-04-01T06:30:00Z' }
	});
	const path = `/api/entries/${created.ref('entry.id')}`;
	const patch = (body: unknown, extra: Record<string, unknown> = {}) =>
		t.req(user, 'PATCH', path, { body, ...extra });
	await patch({});
	await patch({ servings: 2 });
	await patch({ notes: null });
	await patch({ notes: 'neu', mealType: 'dinner' });
	await patch({ date: '2026-04-01' });
	await patch({ date: '2026-03-29' });
	await patch({ date: '2026-04-02', eatenAt: '2026-04-02T12:00:00+05:30' });
	await patch({ foodId: ids.foodMin, quickName: 'x', quickNutrients: { sugar: 1 } });
	await patch({ quickNutrients: {} });
	await patch({ quickNutrients: { fluoride: 2 } });
	await patch({ quickNutrients: null, quickName: null });
	await patch({ recipeId: ids.recipeHalf, mealType: 'Brunch' });
	await patch({ plannedMealId: t.id('x'), unknown: 1 });
	await patch({ mealType: 'nope' }, { status: 400 });
	await patch({ servings: -1 }, { status: 400 });
	await patch({ foodId: other.ids.foodFull }, { status: 404 });
	await patch({ recipeId: other.ids.recipeFull }, { status: 404 });
	await patch(
		{ servings: 9 },
		{ headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }, status: 409 }
	);
	await patch({ servings: 9 }, { headers: { 'x-client-edited-at': '2099-01-01T00:00:00Z' } });
	await t.req(other, 'PATCH', path, { body: { servings: 3 }, status: 404 });
	await t.req(user, 'PATCH', `/api/entries/${t.id('none')}`, {
		body: { servings: 3 },
		headers: { 'x-client-edited-at': '2026-04-01T00:00:00Z' },
		status: 409
	});
	await t.req(user, 'PATCH', '/api/entries/1', { body: {}, status: 400 });
	await t.req(user, 'DELETE', path, {
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409
	});
	await t.req(other, 'DELETE', path);
	await t.req(user, 'DELETE', path);
	await t.req(user, 'DELETE', path);
	await t.req(null, 'DELETE', path, { status: 401 });
});

scenario('entries: moving keeps the wall clock across daylight saving', async (t) => {
	const user = await t.user();
	await t.sql(`UPDATE user_preferences SET time_zone = 'Europe/Zurich' WHERE user_id = $1`, [
		user.id
	]);
	const created = await t.req(user, 'POST', '/api/entries', {
		body: {
			...base,
			date: '2026-03-28',
			foodId: user.ids.foodFull,
			eatenAt: '2026-03-28T01:30:00Z'
		}
	});
	const path = `/api/entries/${created.ref('entry.id')}`;
	for (const date of ['2026-03-29', '2026-10-25', '2026-03-28']) {
		await t.req(user, 'PATCH', path, { body: { date } });
		await t.req(user, 'POST', '/api/entries/copy', {
			query: { fromDate: date, toDate: '2026-12-01' }
		});
	}
});

scenario('entries: copy a day', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const copy = (
		who: typeof user,
		fromDate: string,
		toDate: string,
		status?: number,
		compare?: typeof inAnyOrder
	) => t.req(who, 'POST', '/api/entries/copy', { query: { fromDate, toDate }, status, compare });
	await copy(user, DAY, '2026-05-05', 200, inAnyOrder);
	await t.req(user, 'GET', '/api/entries', {
		query: { date: '2026-05-05' },
		compare: inAnyOrder
	});
	await copy(user, '2026-05-05', '2026-05-05', 200, inAnyOrder);
	await copy(user, '2020-01-01', '2026-05-05');
	await copy(empty, DAY, '2026-05-05');
	await copy(user, '2020-01-01', '2026-13-05');
	await copy(user, DAY, '2026-13-05', 500);
	await copy(user, DAY, 'x', 400);
	await copy(user, 'x', DAY, 400);
	await t.req(user, 'POST', '/api/entries/copy', { status: 400 });
	await t.req(null, 'POST', '/api/entries/copy', { status: 401 });
});
