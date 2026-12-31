import { scenario, type Scenario, type User } from '../lib/scenario';

const range = { from: '2026-02-01', to: '2026-04-30' };
const list = (t: Scenario, who: User, query: Record<string, string> = range, status?: number) =>
	t.req(who, 'GET', '/api/meal-plan', { query, ...(status ? { status } : {}) });
const at = (time: string) => ({ 'x-client-edited-at': time });

scenario('list and ranges', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	await list(t, user);
	await list(t, empty);
	await t.req(user, 'GET', '/api/meal-plan', { query: range, as: 'session' });
	await list(t, user, { from: '2026-03-03', to: '2026-03-03' });
	await list(t, user, { from: '2026-01-01', to: '2027-02-04' });
	for (const query of [
		{},
		{ from: '2026-03-01' },
		{ to: '2026-03-01' },
		{ from: '', to: '' },
		{ from: '2026-3-1', to: 'x' },
		{ from: '2026-02-30', to: '2026-03-01' },
		{ from: '2026-03-02', to: '2026-03-01' },
		{ from: '2026-01-01', to: '2027-02-05' },
		{ from: '1899-12-31', to: '1900-01-02' },
		{ from: '2100-12-31', to: '2101-01-01' }
	] as Record<string, string>[]) {
		await list(t, user, query, 400);
	}
	await t.req(null, 'GET', '/api/meal-plan', { query: range, status: 401 });
});

scenario('recipe nutrients, ties and a meal without a source left', async (t) => {
	const user = await t.user();
	const insert = (name: string, extra: Record<string, unknown>) => {
		const row = {
			id: t.id(name),
			user_id: user.id,
			date: '2026-03-10',
			meal_type: 'Lunch',
			created_at: '2026-03-01T10:00:00.123456Z',
			updated_at: '2026-03-01T10:00:00.123456Z',
			...extra
		};
		const keys = Object.keys(row);
		return t.sql(
			`INSERT INTO planned_meals (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`)})`,
			Object.values(row)
		);
	};
	await insert('a', { recipe_id: user.ids.recipeHalf, servings: 0.3 });
	await insert('b', { recipe_id: user.ids.recipeFull, servings: 1.7, people: 50 });
	await insert('c', { food_id: user.ids.foodUnicode });
	await insert('d', { food_id: user.ids.foodMax });
	await insert('e', {
		quick_name: 'x',
		quick_calories: 1234.5,
		quick_protein: 1.05,
		quick_fiber: 0.15
	});
	await list(t, user, { from: '2026-03-10', to: '2026-03-10' });
});

scenario('create, replace and retry', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const post = (body: unknown, status = 201, headers?: Record<string, string>, who = user) =>
		t.req(who, 'POST', '/api/meal-plan', { body, status, headers });
	const base = { date: '2026-04-01', mealType: 'lunch' };
	await post({ ...base, foodId: user.ids.foodFull });
	await post({
		...base,
		recipeId: user.ids.recipeFull,
		cookedServings: 4,
		servings: 1.5,
		people: 2
	});
	await post({
		...base,
		mealType: 'Nachmittagsjause 🍵',
		quickName: '  Fondue 🫕  ',
		quickCalories: 900.55,
		quickProtein: 45.25,
		quickCarbs: 0,
		quickFat: 3.149,
		quickFiber: 1e-7
	});
	const id = t.id('meal');
	await post({ ...base, id, quickName: 'Pizza', quickCalories: 700 });
	await post({ ...base, id, quickName: 'Pizza', quickCalories: 700 });
	await post({ ...base, id, foodId: user.ids.foodMin, quickCalories: 5, date: '2026-04-02' });
	await post({ ...base, id, recipeId: user.ids.recipeHalf, foodId: null, quickName: null });
	await post({ ...base, id: id.toUpperCase(), quickName: 'Gross' });
	await post({ ...base, id, quickName: 'taken' }, 404, undefined, other);
	await post({ ...base, id, quickName: 'taken' }, 409, at('2026-12-01T00:00:00Z'), other);
	await post({ ...base, id, quickName: 'old' }, 409, at('2020-01-01T00:00:00Z'));
	await post({ ...base, id, quickName: 'future' }, 201, at('2099-01-01T00:00:00Z'));
	await post(
		{ ...base, id: t.id('dated'), quickName: 'offline' },
		201,
		at('2026-03-05T08:00:00.5Z')
	);
	await post(
		{ ...base, id: t.id('dated'), quickName: 'same time' },
		201,
		at('2026-03-05T08:00:00.500Z')
	);
	await post({ ...base, quickName: 'unreadable' }, 201, at('yesterday'));
	await list(t, user);
});

scenario(
	'refused creates',
	async (t) => {
		const user = await t.user();
		const other = await t.user();
		const base = { date: '2026-04-01', mealType: 'Lunch' };
		const quick = { ...base, quickName: 'x' };
		for (const body of [
			{},
			[],
			null,
			'x',
			base,
			{ ...quick, foodId: user.ids.foodFull },
			{ ...quick, quickName: '   ' },
			{ ...quick, quickName: 'x'.repeat(201) },
			{ ...quick, mealType: '' },
			{ ...quick, mealType: '   ' },
			{ ...quick, mealType: 'x'.repeat(51) },
			{ ...quick, mealType: 'Znüni' },
			{ ...quick, date: '1899-01-01' },
			{ ...quick, date: '2026-02-30' },
			{ ...quick, servings: 0 },
			{ ...quick, servings: 1001 },
			{ ...quick, servings: '2' },
			{ ...quick, people: 0 },
			{ ...quick, people: 1.5 },
			{ ...quick, people: 51 },
			{ ...quick, cookedServings: -1 },
			{ ...quick, quickCalories: -1 },
			{ ...quick, leftoverOfId: 'x' },
			{ ...quick, id: 'x' },
			{ ...base, foodId: 'x' },
			{ ...base, foodId: other.ids.foodFull },
			{ ...base, recipeId: other.ids.recipeFull },
			{ ...base, foodId: t.id('gone'), mealType: 'Nope' }
		]) {
			const answer = await t.req(user, 'POST', '/api/meal-plan', { body });
			t.same('refused', answer.status >= 400, true);
		}
		await t.req(user, 'POST', '/api/meal-plan', { raw: '{', status: 400 });
		await t.req(null, 'POST', '/api/meal-plan', { body: quick, status: 401 });
	},
	{ refusals: true }
);

scenario(
	'storage errors',
	async (t) => {
		const user = await t.user({ empty: true });
		const body = { date: '2026-04-01', mealType: 'Lunch', quickName: 'x' };
		await t.req(user, 'POST', '/api/meal-plan', {
			body: { ...body, quickCalories: 1e39 },
			status: 500
		});
		await t.req(user, 'POST', '/api/meal-plan', {
			body: { ...body, quickName: 'a\u0000b' },
			status: 500
		});
		await t.req(user, 'POST', '/api/meal-plan', { body: { ...body, mealType: ' ' }, status: 400 });
		await t.req(user, 'PATCH', `/api/meal-plan/${t.id('gone')}`, {
			body: { mealType: ' ' },
			status: 400
		});
	},
	{ refusals: true }
);

scenario('leftovers and their cook', async (t) => {
	const user = await t.user();
	const { ids } = user;
	const post = async (name: string, extra: Record<string, unknown>) => {
		await t.req(user, 'POST', '/api/meal-plan', {
			body: { id: t.id(name), date: '2026-05-01', mealType: 'Dinner', ...extra },
			status: 201
		});
	};
	const patch = (name: string, body: unknown, status?: number) =>
		t.req(user, 'PATCH', `/api/meal-plan/${t.id(name)}`, { body, status });

	await post('cook', { recipeId: ids.recipeFull, cookedServings: 6 });
	await post('one', { recipeId: ids.recipeFull, leftoverOfId: t.id('cook'), date: '2026-05-02' });
	await post('two', { recipeId: ids.recipeFull, leftoverOfId: t.id('one'), date: '2026-05-03' });
	await post('other dish', { foodId: ids.foodFull, leftoverOfId: t.id('cook') });
	await post('gone', { recipeId: ids.recipeFull, leftoverOfId: t.id('nobody') });
	await post('cook', { recipeId: ids.recipeFull, leftoverOfId: t.id('cook'), cookedServings: 6 });
	await post('cook', { recipeId: ids.recipeFull, leftoverOfId: t.id('two'), cookedServings: 6 });
	await post('word', { quickName: 'Suppe' });
	await post('word rest', { quickName: 'Suppe', leftoverOfId: t.id('word') });
	await post('word other', { quickName: 'Salat', leftoverOfId: t.id('word') });
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });

	await patch('word', { quickName: 'Eintopf' });
	await patch('word rest', { leftoverOfId: t.id('word') });
	await patch('word rest', { quickName: 'Eintopf', leftoverOfId: t.id('word') });
	await patch('word', { quickCalories: 100 });
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });

	await patch('cook', { servings: 2, people: 4, cookedServings: 8 });
	await patch('cook', { recipeId: ids.recipeFull, date: '2026-05-04', mealType: 'breakfast' });
	await patch('cook', {});
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });
	await patch('cook', { foodId: ids.foodMin });
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });
	await patch('one', { leftoverOfId: null });
	await patch('two', { leftoverOfId: t.id('cook') });
	await patch('two', { foodId: ids.foodMin, leftoverOfId: t.id('cook') });
	await patch('two', { recipeId: ids.recipeHalf, cookedServings: 3 });
	await patch('two', { recipeId: ids.recipeFull });
	await patch('one', { foodId: null, recipeId: null, quickName: null, quickCalories: null });
	await patch('one', { quickCalories: 12 });
	await patch('one', { quickName: 'jetzt ein Wort', cookedServings: null });
	await patch('one', { foodId: ids.foodUnicode, quickCalories: 3 });
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });

	// Two meals that name each other, which only old rows can.
	await t.sql(`UPDATE planned_meals SET leftover_of_id = $1 WHERE id = $2`, [
		t.id('two'),
		t.id('gone')
	]);
	await t.sql(`UPDATE planned_meals SET leftover_of_id = $1 WHERE id = $2`, [
		t.id('gone'),
		t.id('two')
	]);
	await post('cycle', { recipeId: ids.recipeFull, leftoverOfId: t.id('gone') });
	await t.req(user, 'DELETE', `/api/meal-plan/${t.id('cook')}`);
	await list(t, user, { from: '2026-05-01', to: '2026-05-31' });
});

scenario(
	'update conflicts and ownership',
	async (t) => {
		const user = await t.user();
		const other = await t.user();
		const path = `/api/meal-plan/${user.ids.plannedCook}`;
		await t.req(user, 'PATCH', path, { body: { servings: 3 }, as: 'session' });
		await t.req(user, 'PATCH', path, {
			body: { servings: 4 },
			headers: at('2026-01-01T00:00:00Z'),
			status: 409
		});
		await t.req(user, 'PATCH', path, {
			body: { servings: 5 },
			headers: at('2099-01-01T00:00:00Z')
		});
		await t.req(other, 'PATCH', path, { body: { servings: 1 }, status: 404 });
		await t.req(other, 'PATCH', path, {
			body: { servings: 1 },
			headers: at('2099-01-01T00:00:00Z'),
			status: 409
		});
		for (const body of [
			null,
			[],
			{ foodId: user.ids.foodFull, recipeId: user.ids.recipeFull },
			{ foodId: other.ids.foodFull },
			{ recipeId: t.id('gone') },
			{ mealType: 'Znüni' },
			{ servings: null },
			{ date: '3000-01-01' },
			{ leftoverOfId: 5 }
		]) {
			const answer = await t.req(user, 'PATCH', path, { body });
			t.same('refused', answer.status >= 400, true);
		}
		await t.req(user, 'PATCH', path, { raw: '{', status: 400 });
		await t.req(user, 'PATCH', '/api/meal-plan/x', { body: {}, status: 400 });
		await t.req(user, 'PATCH', `/api/meal-plan/${user.ids.plannedCook.toUpperCase()}`, {
			body: { leftoverOfId: user.ids.plannedCook }
		});
		await t.req(null, 'PATCH', path, { body: {}, status: 401 });
	},
	{ refusals: true }
);

scenario('logged meals and deleting', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const id = t.id('meal');
	await t.req(user, 'POST', '/api/meal-plan', {
		body: { id, date: '2026-05-01', mealType: 'Dinner', foodId: user.ids.foodFull },
		status: 201
	});
	const entry = await t.req(user, 'POST', '/api/entries', {
		body: {
			date: '2026-05-01',
			mealType: 'Dinner',
			foodId: user.ids.foodFull,
			servings: 1,
			plannedMealId: id
		},
		status: 201
	});
	await list(t, user, { from: '2026-05-01', to: '2026-05-01' });
	await t.req(user, 'DELETE', `/api/entries/${entry.ref('entry.id')}`);
	await list(t, user, { from: '2026-05-01', to: '2026-05-01' });
	await t.req(user, 'DELETE', `/api/meal-plan/${user.ids.plannedLogged}`);
	await t.req(other, 'DELETE', `/api/meal-plan/${id}`, { status: 404 });
	await t.req(user, 'DELETE', `/api/meal-plan/${id}`, {
		headers: at('2020-01-01T00:00:00Z'),
		status: 409
	});
	await t.req(user, 'DELETE', `/api/meal-plan/${id}`, { headers: at('2099-01-01T00:00:00Z') });
	await t.req(user, 'DELETE', `/api/meal-plan/${id}`, {
		headers: at('2099-01-01T00:00:00Z'),
		status: 404
	});
	await t.req(user, 'DELETE', `/api/meal-plan/${id}`, { status: 404 });
	await t.req(user, 'DELETE', '/api/meal-plan/x', { status: 400 });
	await t.req(null, 'DELETE', `/api/meal-plan/${id}`, { status: 401 });
	await list(t, user);
});
