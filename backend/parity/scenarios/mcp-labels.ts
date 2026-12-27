import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('mcp labels: listing what needs work', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	await t.sql(`update foods set ingredients_text = $2 where id = $1`, [
		user.ids.foodMin,
		'x'.repeat(199) + '🍮' + 'y'
	]);
	await t.sql(`update foods set ingredients_text = '' where id = $1`, [user.ids.foodMax]);
	for (const c of [client, bare]) {
		await c.call('list_unlabeled_foods');
		await c.call('list_unlabeled_recipes', {});
		await c.call('list_labels');
	}
	for (const name of ['list_unlabeled_foods', 'list_unlabeled_recipes']) {
		await client.call(name, { minLabels: 20 });
		await client.call(name, { minLabels: 3, limit: 2, offset: 1 });
		await client.call(name, { offset: 100 });
		await client.call(name, { minLabels: 0 });
		await client.call(name, { limit: 201 });
	}
});

scenario('mcp labels: writing', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const { foodFull, foodMin, recipeFull, recipeHalf } = user.ids;
	for (const [tool, key, id, second] of [
		['set_food_labels', 'foodId', foodFull, foodMin],
		['set_recipe_labels', 'recipeId', recipeFull, recipeHalf]
	]) {
		await client.call(tool, {
			[key]: id,
			labels: ['Bananas', 'banana', 'Crème', 'a b c d', '', 'bread!']
		});
		await client.call(tool, { [key]: id.toUpperCase(), labels: ['cup'] });
		await client.call(tool, { [key]: id, labels: [] });
		await client.call(tool, { [key]: NOBODY, labels: ['cup'] });
		await stranger.call(tool, { [key]: id, labels: ['cup'] });
		await client.call(tool, { [key]: 'x', labels: ['cup'] });
		const many = Array.from({ length: 20 }, (_, i) => `thing${String.fromCharCode(97 + i)}`);
		await client.call(tool, { [key]: second, labels: many });
		const batch = `${tool}_batch`;
		await client.call(batch, {
			items: [
				{ [key]: second, labels: ['cup', 'soup'] },
				{ [key]: NOBODY, labels: ['cup'] },
				{ [key]: id, labels: ['soup', 'Soups'] }
			]
		});
		await client.call(batch, { mode: 'replace', items: [{ [key]: id, labels: [] }] });
		await client.call(batch, { mode: 'extend', items: [{ [key]: id, labels: ['lid'] }] });
		await client.call(batch, { items: [] });
		await stranger.call(batch, { items: [{ [key]: id, labels: ['cup'] }] });
	}
	await client.call('list_labels', {});
	await client.call('list_unlabeled_foods', { minLabels: 20 });
	await client.call('list_unlabeled_recipes', { minLabels: 20 });
});
