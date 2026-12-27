import { scenario } from '../lib/scenario';

const URL = '/api/meal-types';

scenario('create, order, change and delete', async (t) => {
	const user = await t.user();
	const other = await t.user({ empty: true });
	await t.req(user, 'GET', URL);
	await t.req(other, 'GET', URL);
	const late = await t.req(user, 'POST', URL, {
		body: { name: 'Zvieri', sortOrder: 9, userId: other.id },
		status: 201
	});
	await t.req(user, 'POST', URL, { body: { name: 'Znüni 🥨', sortOrder: 1 }, status: 201 });
	await t.req(user, 'GET', URL);
	const id = late.ref('mealType.id');
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { name: 'Vesper' } });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { sortOrder: 0 } });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { name: 'Brunch', sortOrder: 3 } });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: {}, status: 500 });
	await t.req(user, 'PATCH', `${URL}/${id}`, { body: { other: 1 }, status: 500 });
	await t.req(other, 'PATCH', `${URL}/${id}`, { body: { name: 'x' }, status: 404 });
	await t.req(user, 'PATCH', `${URL}/${t.id('missing')}`, { body: { name: 'x' }, status: 404 });
	await t.req(user, 'PATCH', `${URL}/nope`, { body: {}, status: 400 });
	await t.req(user, 'PATCH', `${URL}/${id}`, { raw: '{', status: 400 });
	await t.req(other, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/${id}`);
	await t.req(user, 'DELETE', `${URL}/nope`, { status: 400 });
	await t.req(user, 'GET', URL);
});

scenario('a meal type with a favourite window stays', async (t) => {
	const user = await t.user({ empty: true });
	const created = await t.req(user, 'POST', URL, {
		body: { name: 'Znacht', sortOrder: 0 },
		status: 201
	});
	const id = created.ref('mealType.id');
	const window = { mealType: 'Znacht', customMealTypeId: id, startTime: '18:00', endTime: '20:00' };
	await t.req(user, 'PATCH', '/api/preferences', { body: { favoriteMealTimeframes: [window] } });
	await t.req(user, 'DELETE', `${URL}/${id}`, { status: 409 });
});

scenario(
	'refused input',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const body of [
			null,
			[],
			{ name: '', sortOrder: 0 },
			{ name: 'x'.repeat(51), sortOrder: 0 },
			{ name: 'x', sortOrder: -1 },
			{ name: 'x', sortOrder: 1.5 },
			{ name: 'x', sortOrder: '1' }
		]) {
			await t.req(user, 'POST', URL, { body });
			await t.req(user, 'PATCH', `${URL}/${t.id('any')}`, { body });
		}
		await t.req(user, 'POST', URL, { body: {} });
		await t.req(user, 'POST', URL, { raw: '{', status: 400 });
		await t.req(user, 'POST', URL, { body: { name: 'x', sortOrder: 3000000000 }, status: 500 });
		await t.req(null, 'GET', URL, { status: 401 });
		await t.req(null, 'POST', URL, { body: { name: 'x', sortOrder: 0 }, status: 401 });
		await t.req(null, 'DELETE', `${URL}/${t.id('any')}`, { status: 401 });
		await t.req(null, 'PATCH', `${URL}/${t.id('any')}`, { body: {}, status: 401 });
	},
	{ refusals: true }
);
