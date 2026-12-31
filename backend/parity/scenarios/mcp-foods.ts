import { mcp } from '../lib/mcp';
import { unordered } from '../lib/normalize';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';

const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

// The duplicate search reads the foods without an order, so the members of a group
// come as the query plan has them.
const anyOrder: RequestOptions = {
	compare: (ts, go) => {
		const [a, b] = [ts, go].map((answer) => {
			const data = answer.text.split('\n').find((line) => line.startsWith('data: '))!;
			return unordered(JSON.stringify(JSON.parse(data.slice(6)).result.structuredContent));
		});
		return a === b ? [] : [`differs\n    ts: ${a}\n    go: ${b}`];
	}
};

const base = {
	name: 'Haferflocken',
	servingSize: 40,
	servingUnit: 'g',
	calories: 150,
	protein: 5,
	carbs: 25,
	fat: 3,
	fiber: 4
};

scenario('mcp foods: search', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	for (const query of [
		'',
		'  ',
		'skyr',
		'emmi',
		'Skyrr',
		'yogurt',
		'ei',
		'%',
		'_',
		'\\',
		'焦糖',
		'nothing at all'
	]) {
		await client.call('search_foods', { query });
	}
	await client.call('search_foods', { query: '', limit: 1 });
	await client.call('search_foods', { query: '', limit: 2, offset: 1 });
	await client.call('search_foods', { query: '', offset: 0 });
	await client.call('search_foods', { query: '', offset: 500 });
	await client.call('search_foods', { query: '', offset: 9007199254740991 });
	await client.call('search_foods', { query: 'a', limit: 100 });
	await client.call('search_foods', { query: 'a', limit: 0 });
	await client.call('search_foods', {});
	await bare.call('search_foods', { query: '' });
	await bare.call('search_foods', { query: 'skyr' });
});

scenario('mcp foods: create and its conflicts', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const made = await client.call('create_food', base);
	const id = made.ref('foodId');
	await client.call('create_food', {
		...base,
		name: ' Müsli 🥣 ',
		brand: 'Bio',
		barcode: '4000000000001',
		isFavorite: true,
		rating: 4,
		ratingNote: 'gut',
		nutriScore: 'a',
		novaGroup: 1,
		additives: ['en:e330', 'x'],
		ingredientsText: 'Hafer',
		imageUrl: '/uploads/a.webp',
		calcium: 12.5,
		vitaminD: null,
		calories: 0.1234567,
		categoriesTags: ['en:breakfast-cereals', 'en:mueslis', 'en:plant-based-foods'],
		unknown: 1
	});
	await client.call('create_food', { ...base, barcode: '4000000000001' });
	await client.call('create_food', { ...base, barcode: '7610000000017' });
	await client.call('create_food', { ...base, barcode: '' });
	await client.call('create_food', { ...base, barcode: null, brand: null, categoriesTags: [] });
	await client.call('create_food', { ...base, servingUnit: 'bag' });
	await client.call('create_food', { ...base, servingSize: 0 });
	await client.call('create_food', { ...base, calories: 1e39 });
	await client.call('create_food', { ...base, novaGroup: 7, rating: 2.5 });
	await client.call('create_food', { name: 'x' });
	await client.call('create_food');
	await client.call('get_food', { foodId: id });
});

scenario('mcp foods: get, barcode, update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const { foodFull, foodMin, foodDeleted } = user.ids;
	await client.call('get_food', { foodId: foodFull });
	await client.call('get_food', { foodId: foodFull.toUpperCase() });
	await client.call('get_food', { foodId: foodMin });
	await stranger.call('get_food', { foodId: foodFull });
	await client.call('get_food', { foodId: NOBODY });
	await client.call('get_food', { foodId: 'nope' });
	await client.call('get_food', { foodId: foodDeleted });
	await client.read(`food://${foodFull}`);
	await client.read('food://nope');
	await client.call('find_food_by_barcode', { barcode: '7610000000017' });

	await client.call('update_food', { foodId: foodFull, name: 'Skyr neu', rating: null });
	await client.call('update_food', { foodId: foodFull.toUpperCase(), brand: null });
	await client.call('update_food', { foodId: foodFull });
	await client.call('update_food', {
		foodId: foodFull,
		categoriesTags: ['en:yogurts'],
		barcode: '',
		calcium: 3
	});
	await client.call('update_food', { foodId: foodFull, imageUrl: null });
	await client.call('update_food', { foodId: foodMin, barcode: '4000000000002' });
	await client.call('update_food', { foodId: foodFull, barcode: '4000000000002' });
	await stranger.call('update_food', { foodId: foodFull, name: 'x' });
	await client.call('update_food', { foodId: NOBODY, name: 'x' });
	await client.call('update_food', { foodId: 'nope', name: 'x' });
	await client.call('update_food', { foodId: foodFull, name: '' });

	await stranger.call('delete_food', { foodId: foodFull });
	await client.call('delete_food', { foodId: NOBODY });
	await client.call('delete_food', { foodId: 'nope' });
	await client.call('delete_food', { foodId: foodFull });
	await client.call('delete_food', { foodId: foodFull, force: false });
	await client.call('delete_food', { foodId: foodFull, force: true });
	await client.call('delete_food', { foodId: user.ids.foodVitaminD, force: true });
	const made = await client.call('create_food', base);
	const id = made.ref('foodId');
	await t.req(user, 'POST', '/api/entries', {
		body: { foodId: id, mealType: 'Lunch', servings: 1, date: '2026-03-02' }
	});
	await client.call('delete_food', { foodId: id });
	await client.call('delete_food', { foodId: id, force: true });
	await client.call('delete_food', { foodId: id });
	const only = (await client.call('create_food', { ...base, name: 'Only one' })).ref('foodId');
	await client.call('create_recipe', {
		name: 'Single',
		totalServings: 1,
		ingredients: [{ foodId: only, quantity: 40, servingUnit: 'g' }]
	});
	await client.call('delete_food', { foodId: only });
	await client.call('delete_food', { foodId: only, force: true });
});

scenario('mcp foods: recent, favorites, usage and brands', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const bare = await connected(t, empty);
	for (const limit of [undefined, 1, 0, -1, 2.5, 1e30, 100]) {
		await client.call('list_recent_foods', limit === undefined ? {} : { limit });
	}
	await bare.call('list_recent_foods', {});
	await client.call('list_favorites');
	await bare.call('list_favorites', {});
	await client.read('favorites://list');

	const { foodFull, foodVitaminD, foodMin } = user.ids;
	for (const foodId of [foodFull, foodVitaminD, foodMin, NOBODY, foodFull.toUpperCase()]) {
		await client.call('get_food_usage', { foodId });
	}
	await client.call('get_food_usage', { foodId: foodFull, limit: 1 });
	await client.call('get_food_usage', { foodId: foodFull, limit: 200 });
	await client.call('get_food_usage', { foodId: foodFull, limit: 0 });
	await client.call('get_food_usage', { foodId: 'nope' });
	await stranger.call('get_food_usage', { foodId: foodFull });

	for (const [name, brand] of [
		['a', 'Coop'],
		['b', ' coop '],
		['c', 'COOP'],
		['d', 'Migros'],
		['e', 'Ärger'],
		['f', '  ']
	]) {
		await client.call('create_food', { ...base, name, brand });
	}
	await client.call('list_food_brands');
	await client.call('list_food_brands', { query: ' OO ' });
	await client.call('list_food_brands', { query: 'ä' });
	await client.call('list_food_brands', { query: '' });
	await client.call('list_food_brands', { query: 'zzz' });
	await client.call('list_food_brands', { limit: 1 });
	await client.call('list_food_brands', { limit: 501 });
	await bare.call('list_food_brands', {});
});

scenario('mcp foods: duplicates and merging', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const bare = await connected(t, empty);
	await bare.call('find_duplicate_foods');
	await client.call('find_duplicate_foods');
	// Fixed ids, since a group's key is ordered by them.
	const make = async (n: number, name: string, over: Record<string, unknown> = {}) => {
		const id = t.id(`duplicate ${n}`);
		await t.sql(
			`insert into foods (id, user_id, name, brand, barcode, rating, image_url, calcium,
				serving_size, serving_unit, calories, protein, carbs, fat, fiber)
			values ($1, $2, $3, $4, $5, $6, $7, $8, 40, 'g', 150, 5, 25, 3, 4)`,
			[
				id,
				user.id,
				name,
				over.brand ?? null,
				over.barcode ?? null,
				over.rating ?? null,
				over.imageUrl ?? null,
				over.calcium ?? null
			]
		);
		return id;
	};
	const keeper = await make(1, 'Joghurt Natur', { barcode: '7640000000006' });
	const source = await make(2, 'Joghurt Natur', { brand: 'Coop', calcium: 5 });
	const second = await make(3, 'joghurt  natur', { rating: 3, imageUrl: '/uploads/x.webp' });
	await client.call('find_duplicate_foods', {}, anyOrder);
	await t.req(user, 'POST', '/api/entries', {
		body: { foodId: source, mealType: 'Lunch', servings: 2, date: '2026-03-02' }
	});
	await client.call('merge_foods', { keeperId: keeper, sourceIds: [keeper] });
	await client.call('merge_foods', { keeperId: keeper, sourceIds: [NOBODY] });
	await stranger.call('merge_foods', { keeperId: keeper, sourceIds: [source] });
	await client.call('merge_foods', { keeperId: keeper, sourceIds: [] });
	await client.call('merge_foods', { keeperId: 'x', sourceIds: [source] });
	for (const overrides of [
		{ name: null },
		{ calories: 'abc' },
		{ novaGroup: 2.5 },
		{ additives: { a: 1 }, calories: -1, servingUnit: 'bag' }
	]) {
		await client.call('merge_foods', { keeperId: keeper, sourceIds: [source], overrides });
	}
	await client.call('merge_foods', {
		keeperId: keeper,
		sourceIds: [source, source],
		overrides: {
			name: 'Zusammen',
			brand: null,
			calories: '120',
			isFavorite: true,
			additives: ['a'],
			nutriScore: 'zzz',
			id: NOBODY,
			userId: other.id
		}
	});
	await client.call('merge_foods', { keeperId: keeper, sourceIds: [second], overrides: {} });
	await client.call('find_duplicate_foods', {}, anyOrder);
	await client.call('get_food', { foodId: keeper });
});

// The overrides of a merge are not validated: whatever is sent reaches the database.
scenario('mcp foods: merging with odd override values', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const keeper = (await client.call('create_food', base)).ref('foodId');
	const cases: [string, unknown[]][] = [
		['name', [123, true, [], ['a', 'b'], [1, [2]], {}, { toString: 1 }, null]],
		['barcode', [['a', null], '', null]],
		['calories', [1.5, ' 7 ', ['7'], true]],
		['calcium', ['', null, 1e300]],
		['isFavorite', ['yes', 1, null]],
		['rating', [[3], 9]],
		['additives', [[null], [1, 'a"b'], [{}], 'x']],
		['servingUnit', ['ml', 'bag']]
	];
	let n = 0;
	for (const [field, values] of cases) {
		for (const value of values) {
			const id = t.id(`source ${n++}`);
			await t.sql(
				`insert into foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber)
				values ($1, $2, 'Quelle', 40, 'g', 150, 5, 25, 3, 4)`,
				[id, user.id]
			);
			await client.call(
				'merge_foods',
				{ keeperId: keeper, sourceIds: [id], overrides: { [field]: value } },
				{ note: `${field} = ${JSON.stringify(value)}` }
			);
		}
	}
});

scenario('mcp foods: odd text in labels, searches and writes', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const { foodFull, foodMin, recipeFull } = user.ids;
	await t.sql(`update foods set ingredients_text = $2 where id = $1`, [
		foodMin,
		'x'.repeat(199) + '🍮y'
	]);
	await client.call('list_unlabeled_foods', { minLabels: 20 });
	for (const [tool, key, id] of [
		['set_food_labels', 'foodId', foodFull],
		['set_recipe_labels', 'recipeId', recipeFull]
	]) {
		for (const label of ['a\u0000b', 'a\ud800', '🍎', 'İstanbul', 'a"b,c{d}', 'x'.repeat(100)]) {
			await client.call(tool, { [key]: id, labels: [label] });
			await client.call(`${tool}_batch`, {
				items: [
					{ [key]: id, labels: [label, 'cup'] },
					{ [key]: id, labels: ['bowl'] }
				]
			});
		}
		await client.call(tool, { [key]: id, labels: [] });
	}
	for (const query of ['a\u0000', '%', '_', '\\', 'a\ud800', ' '.repeat(5), 'x'.repeat(500)]) {
		await client.call('search_foods', { query });
		await client.call('list_recipes', { query });
		await client.call('list_food_brands', { query: query.slice(0, 200) });
	}
	for (const patch of [
		{ name: 'a\u0000' },
		{ name: 'a\ud800b' },
		{ servingSize: 1e308 },
		{ calories: 1e39 },
		{ imageUrl: 'javascript:alert(1)' },
		{ imageUrl: 'http://x.example/a.png' },
		{ imageUrl: '/uploads/../x' },
		{ categoriesTags: ['en:yogurts', 'en:dairies'] },
		{ categoriesTags: ['en:yogurts'], barcode: '7610000000017' },
		{ categoriesTags: ['en:yogurts'], barcode: '7610000000017' },
		{ barcode: '' },
		{ barcode: 'a\u0000' }
	]) {
		const made = await client.call('create_food', { ...base, ...patch });
		await client.call('update_food', { foodId: foodMin, ...patch });
		if (made.data?.foodId) await client.call('get_food', { foodId: made.ref('foodId') });
	}
	await client.call('get_food', { foodId: 'a\u0000' });
	await client.call('delete_food', { foodId: 'a\u0000' });
	await client.call('find_food_by_barcode', { barcode: 'a\u0000' });
	await client.call('merge_foods', {
		keeperId: foodFull,
		sourceIds: [foodMin],
		overrides: { name: 'a\u0000' }
	});
});
