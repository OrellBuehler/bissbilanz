import { scenario } from '../lib/scenario';

scenario('favorites', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const { ids } = user;
	for (const who of [user, empty]) {
		await t.req(who, 'GET', '/api/favorites');
		await t.req(who, 'GET', '/api/favorites', { query: { type: 'foods' } });
		await t.req(who, 'GET', '/api/favorites', { query: { type: 'recipes' } });
		await t.req(who, 'GET', '/api/favorites', { query: { type: 'other' } });
	}
	await t.req(user, 'PATCH', `/api/foods/${ids.foodUnicode}`, { body: { isFavorite: true } });
	await t.req(user, 'PATCH', `/api/foods/${ids.foodMax}`, { body: { isFavorite: true } });
	await t.req(user, 'PATCH', `/api/recipes/${ids.recipeHalf}`, { body: { isFavorite: true } });
	for (const [servings, date] of [
		[1, '2026-04-01'],
		[2, '2026-04-02']
	]) {
		await t.req(user, 'POST', '/api/entries', {
			body: { foodId: ids.foodUnicode, mealType: 'lunch', servings, date }
		});
		await t.req(user, 'POST', '/api/entries', {
			body: { recipeId: ids.recipeHalf, mealType: 'lunch', servings, date }
		});
	}
	await t.req(user, 'GET', '/api/favorites', { as: 'session' });
	await t.req(user, 'GET', '/api/favorites', { query: { limit: 1, offset: 5 } });
	await t.req(user, 'GET', '/api/favorites', { query: { limit: 201 }, status: 400 });
	await t.req(user, 'GET', '/api/favorites', { query: { offset: 'x' }, status: 400 });
	await t.req(null, 'GET', '/api/favorites', { status: 401 });
});
