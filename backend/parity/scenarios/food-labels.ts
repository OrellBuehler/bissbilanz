import { scenario } from '../lib/scenario';

const many = (prefix: string, n: number) =>
	Array.from({ length: n }, (_, i) => `${prefix} ${String.fromCharCode(97 + i)}x`);

for (const [kind, key, idName] of [
	['foods', 'foodFull', 'foodId'],
	['recipes', 'recipeFull', 'recipeId']
] as const) {
	scenario(`labels: ${kind} set and read`, async (t) => {
		const user = await t.user();
		const other = await t.user();
		const id = user.ids[key];
		const path = `/api/${kind}/${id}/labels`;
		const put = (body: unknown, extra: Record<string, unknown> = {}) =>
			t.req(user, 'PUT', path, { body, ...extra });
		await t.req(user, 'GET', path);
		await t.req(other, 'GET', path);
		await put({
			labels: ['Bananas', 'Bottles', 'püree', 'ß', 'one two three four', "shepherd's pie"]
		});
		await t.req(user, 'GET', path);
		await put({ labels: ['banana', 'jar'], source: 'llm', confidence: '0.5' });
		await put({ labels: ['box'], source: 'llm', mode: 'extend' });
		await put({ labels: ['box'], source: 'external' });
		await t.req(user, 'GET', path);
		await put({ labels: ['box', 'jar'], mode: 'extend', confidence: 1 });
		await put({ labels: many('l', 20), source: 'catalog', confidence: null });
		await put({ labels: many('m', 20), source: 'llm', mode: 'extend' });
		await t.req(user, 'GET', path);
		await put({ labels: [] }, { headers: { 'x-client-edited-at': '2099-01-01T00:00:00Z' } });
		await put(
			{ labels: ['old'] },
			{ headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }, status: 409 }
		);
		await put(
			{ labels: ['machine'], source: 'llm' },
			{
				headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }
			}
		);
		await t.req(user, 'GET', path);
		await put({ labels: many('n', 21) }, { status: 400 });
		await put({ labels: [''] }, { status: 400 });
		await put({ labels: ['a'], source: 'me', mode: 'x', confidence: 2 }, { status: 400 });
		await t.req(other, 'PUT', path, { body: { labels: ['x'] }, status: 404 });
		await t.req(user, 'PUT', `/api/${kind}/${id.toUpperCase()}/labels`, {
			body: { labels: ['x'] },
			status: 404
		});
		await t.req(user, 'PUT', path, { raw: 'nope', status: 400 });
		await t.req(null, 'GET', path, { status: 401 });
	});

	scenario(`labels: ${kind} batch`, async (t) => {
		const user = await t.user();
		const other = await t.user();
		const items = [
			{ [idName]: user.ids[key], labels: ['Glasses', 'hummus'] },
			{ [idName]: other.ids[key], labels: ['x'] },
			{ [idName]: t.id('missing'), labels: ['x'] },
			{ [idName]: user.ids[kind === 'foods' ? 'foodMin' : 'recipeHalf'], labels: many('k', 20) },
			{ [idName]: user.ids[key], labels: many('z', 20) }
		];
		for (const body of [
			{ items },
			{ items, source: 'llm', confidence: 0.25 },
			{ items: items.slice(0, 1), source: 'llm', mode: 'extend' }
		]) {
			await t.req(user, 'POST', `/api/${kind}/labels`, { body });
		}
		await t.req(user, 'GET', '/api/foods/labels');
		await t.req(user, 'GET', '/api/foods/labels', { query: { kind: 'food' } });
		await t.req(user, 'GET', '/api/foods/labels', { query: { kind: 'supplement' } });
		await t.req(user, 'GET', '/api/foods/labels', { query: { kind: 'recipe' }, status: 400 });
		await t.req(user, 'GET', '/api/foods/labels', { query: { kind: '' }, status: 400 });
		await t.req(user, 'POST', `/api/${kind}/labels`, { body: { items: [] }, status: 400 });
		await t.req(user, 'POST', `/api/${kind}/labels`, {
			body: { items: [{ [idName]: 'x', labels: 'y' }] },
			status: 400
		});
		await t.req(null, 'POST', `/api/${kind}/labels`, { body: {}, status: 401 });
	});
}

scenario('labels: ranking of equal counts', async (t) => {
	const user = await t.user({ empty: true });
	const food = await t.req(user, 'POST', '/api/foods', {
		body: {
			name: 'x',
			servingSize: 1,
			servingUnit: 'g',
			calories: 1,
			protein: 1,
			carbs: 1,
			fat: 1,
			fiber: 1
		}
	});
	await t.req(user, 'PUT', `/api/foods/${food.ref('food.id')}/labels`, {
		body: { labels: ['b', 'a', 'a b', 'ab', '2', '10', 'z9'] }
	});
	await t.req(user, 'GET', '/api/foods/labels');
});

scenario('labels: seeded from the categories of a product', async (t) => {
	const user = await t.user({ empty: true });
	const food = {
		name: 'Cola',
		servingSize: 100,
		servingUnit: 'ml',
		calories: 42,
		protein: 0,
		carbs: 10.6,
		fat: 0,
		fiber: 0
	};
	const categoriesTags = [
		'en:beverages',
		'en:carbonated-drinks',
		'en:sodas',
		'en:colas',
		'en:plant-based-foods',
		'fr:boissons',
		'en:Pâtes',
		'en:cheeses',
		'en:apples',
		'en:breads',
		'en:yogurts'
	];
	const created = await t.req(user, 'POST', '/api/foods', {
		body: { ...food, barcode: '7610000009999', categoriesTags }
	});
	const path = `/api/foods/${created.ref('food.id')}`;
	await t.req(user, 'GET', `${path}/labels`);
	await t.req(user, 'PATCH', path, { body: { categoriesTags } });
	await t.req(user, 'PATCH', path, { body: { categoriesTags: ['en:teas', 'en:apples'] } });
	await t.req(user, 'PATCH', path, {
		body: { categoriesTags: ['en:juices'] },
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409
	});
	await t.req(user, 'PATCH', path, { body: { categoriesTags: ['en:and-more'] } });
	await t.req(user, 'PUT', `${path}/labels`, { body: { labels: ['soda'] } });
	await t.req(user, 'PATCH', path, { body: { categoriesTags } });
	await t.req(user, 'GET', `${path}/labels`);
	await t.req(user, 'POST', '/api/foods', {
		body: { ...food, barcode: '7610000009999', categoriesTags },
		status: 409
	});
});

scenario('labels: a batch the database refuses', async (t) => {
	const user = await t.user();
	const items = [
		{ foodId: user.ids.foodFull, labels: ['bread', 'a "quote", comma'] },
		{ foodId: t.id('none'), labels: ['bread'] },
		{ foodId: user.ids.foodMin, labels: [] }
	];
	await t.req(user, 'POST', '/api/foods/labels', {
		body: { confidence: 1e-50, items: [{ foodId: user.ids.foodFull, labels: ['bread', 'loaf'] }] }
	});
	await t.req(user, 'PUT', `/api/foods/${user.ids.foodFull}/labels`, {
		body: { labels: ['bread'] }
	});
	await t.req(user, 'POST', '/api/foods/labels', {
		body: {
			confidence: 1e-50,
			mode: 'extend',
			items: [{ foodId: user.ids.foodFull, labels: ['bread', 'loaf'] }]
		}
	});
	for (const extra of [{}, { source: 'catalog' }, { mode: 'extend', source: 'llm' }]) {
		await t.req(user, 'POST', '/api/foods/labels', {
			body: { ...extra, confidence: 1e-50, items }
		});
		await t.req(user, 'POST', '/api/recipes/labels', {
			body: {
				...extra,
				confidence: 1e-50,
				items: [{ recipeId: user.ids.recipeFull, labels: ['soup', 'stew'] }]
			}
		});
	}
});
