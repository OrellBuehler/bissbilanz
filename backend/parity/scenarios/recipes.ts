import { scenario } from '../lib/scenario';

scenario('recipes: list, search and read', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const { ids } = user;
	for (const who of [user, empty]) await t.req(who, 'GET', '/api/recipes');
	await t.req(user, 'GET', '/api/recipes', { as: 'session' });
	for (const q of ['oats', 'OATS', 'bowls', 'bowl', '🥣', '%', '_', '\\', 'halb', ' ', 'zzz']) {
		await t.req(user, 'GET', '/api/recipes', { query: { q } });
	}
	for (const query of [
		{ limit: 1 },
		{ limit: 1, offset: 1 },
		{ offset: 5 },
		{ limit: '' },
		{ minLabels: 1 },
		{ unlabeled: 'true' },
		{ q: 'e', limit: 1, minLabels: 5 }
	]) {
		await t.req(user, 'GET', '/api/recipes', { query });
	}
	await t.req(user, 'GET', '/api/recipes', { query: { limit: 0 }, status: 400 });
	await t.req(user, 'GET', '/api/recipes', { query: { minLabels: 'x' }, status: 400 });
	await t.req(user, 'GET', `/api/recipes/${ids.recipeFull}`);
	await t.req(user, 'GET', `/api/recipes/${ids.recipeHalf}`);
	await t.req(user, 'GET', `/api/recipes/${ids.recipeFull}/usage`);
	await t.req(user, 'GET', `/api/recipes/${ids.recipeHalf}/usage`);
	await t.req(empty, 'GET', `/api/recipes/${ids.recipeFull}`, { status: 404 });
	await t.req(empty, 'GET', `/api/recipes/${ids.recipeFull}/usage`, { status: 404 });
	await t.req(user, 'GET', '/api/recipes/x', { status: 400 });
	await t.req(null, 'GET', '/api/recipes', { status: 401 });
});

scenario('recipes: create', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const ingredient = (foodId: string, quantity: unknown, servingUnit: string) => ({
		foodId,
		quantity,
		servingUnit
	});
	const recipe = {
		name: 'Birchermüesli',
		totalServings: 3,
		ingredients: [
			ingredient(ids.foodFull, 0.3, 'kg'),
			ingredient(ids.foodUnicode, '2', 'tbsp'),
			ingredient(ids.foodMin, 1.5, 'fl_oz'),
			ingredient(ids.foodMagnesium, 1, 'oz'),
			ingredient(ids.foodVitaminD, 1, 'lb')
		]
	};
	const post = (body: unknown, extra: Record<string, unknown> = {}) =>
		t.req(user, 'POST', '/api/recipes', { body, ...extra });
	await post(recipe);
	await post({
		...recipe,
		name: 'Zweites Müesli',
		isFavorite: true,
		rating: 2,
		ratingNote: '',
		imageUrl: '/uploads/abc.webp',
		cookedWeight: '450.5',
		steps: [
			{ text: '  mischen  ' },
			{ text: 'servieren', imageUrl: 'https://example.com/a.jpg' },
			{ text: 'x', imageUrl: null }
		],
		totalServings: 0.3
	});
	await post(
		{ ...recipe, name: 'Drittes Müesli', steps: [] },
		{ headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' } }
	);
	for (const body of [
		{},
		{ ...recipe, ingredients: [] },
		{ ...recipe, totalServings: 0 },
		{ ...recipe, isFavorite: 'yes' },
		{ ...recipe, steps: [{ text: '   ' }] },
		{ ...recipe, ingredients: [ingredient('x', -1, 'pint')] }
	]) {
		await post(body, { status: 400 });
	}
	await post(
		{ ...recipe, ingredients: [ingredient(ids.foodFull, 1, 'g'), ingredient(ids.foodMin, 1, 'g')] },
		{ status: 400 }
	);
	await post({ ...recipe, ingredients: [ingredient(other.ids.foodFull, 1, 'g')] }, { status: 404 });
	await post({ ...recipe, totalServings: 1e39 }, { status: 500 });
	await t.req(user, 'POST', '/api/recipes', { raw: 'x', status: 400 });
	await t.req(null, 'POST', '/api/recipes', { body: recipe, status: 401 });
	await t.req(user, 'GET', '/api/recipes');
});

scenario('recipes: update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const path = `/api/recipes/${ids.recipeFull}`;
	const patch = (body: unknown, extra: Record<string, unknown> = {}) =>
		t.req(user, 'PATCH', path, { body, ...extra });
	await patch({});
	await patch({ name: 'Neu', totalServings: 2, rating: null, ratingNote: 'x', cookedWeight: null });
	await patch({ imageUrl: '/uploads/fixture-recipe.webp' });
	await patch({ imageUrl: null });
	await patch({
		ingredients: [
			{ foodId: ids.foodUnicode, quantity: 100, servingUnit: 'ml' },
			{ foodId: ids.foodFull, quantity: 1, servingUnit: 'oz' }
		]
	});
	await patch({
		steps: [{ text: 'eins', imageUrl: '/uploads/fixture-step.webp' }, { text: 'zwei' }]
	});
	await patch({ steps: [] });
	await patch({ ingredients: [] }, { status: 400 });
	await patch(
		{ ingredients: [{ foodId: ids.foodFull, quantity: 1, servingUnit: 'ml' }], name: 'nicht' },
		{ status: 400 }
	);
	await patch(
		{ ingredients: [{ foodId: other.ids.foodFull, quantity: 1, servingUnit: 'g' }] },
		{ status: 404 }
	);
	await t.req(user, 'GET', path);
	await patch(
		{ name: 'alt' },
		{ headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }, status: 409 }
	);
	await patch({ name: 'neu' }, { headers: { 'x-client-edited-at': '2099-01-01T00:00:00Z' } });
	await t.req(other, 'PATCH', path, { body: { name: 'x' }, status: 404 });
	await t.req(user, 'PATCH', `/api/recipes/${t.id('none')}`, { body: {}, status: 404 });
	await t.req(user, 'DELETE', path, {
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409
	});
	await t.req(other, 'DELETE', path);
	await t.req(user, 'DELETE', path, { status: 409 });
	await t.req(user, 'DELETE', path, { query: { force: 'true' } });
	await t.req(user, 'DELETE', path);
	await t.req(user, 'DELETE', `/api/recipes/${ids.recipeHalf}`);
	await t.req(user, 'GET', '/api/recipes');
	await t.req(null, 'DELETE', path, { status: 401 });
});

scenario('recipes: replaced images are removed', async (t) => {
	const user = await t.user({ empty: true });
	const { mkdirSync, writeFileSync, readdirSync } = await import('node:fs');
	const names = ['aa01', 'aa02', 'aa03', 'aa04', 'aa05', 'aa06'].map(
		(prefix) => `${prefix}-${t.salt.replace(/[^a-f0-9]/g, '')}.webp`
	);
	for (const side of ['ts', 'go'] as const) {
		mkdirSync(t.uploads[side], { recursive: true });
		for (const name of names) writeFileSync(`${t.uploads[side]}/${name}`, name);
	}
	const url = names.map((name) => `/uploads/${name}`);
	for (const name of names) {
		await t.sql(`INSERT INTO uploads (filename, user_id) VALUES ($1, $2)`, [name, user.id]);
	}
	const present = () => {
		const [ts, go] = (['ts', 'go'] as const).map((side) =>
			readdirSync(t.uploads[side])
				.filter((f) => names.includes(f))
				.sort()
		);
		t.same('files', ts, go);
	};
	const food = (name: string, imageUrl: string) =>
		t.req(user, 'POST', '/api/foods', {
			body: {
				name,
				imageUrl,
				servingSize: 100,
				servingUnit: 'g',
				calories: 1,
				protein: 1,
				carbs: 1,
				fat: 1,
				fiber: 1
			}
		});
	const a = await food('a', url[0]);
	const b = await food('b', url[5]);
	const recipe = await t.req(user, 'POST', '/api/recipes', {
		body: {
			name: 'r',
			totalServings: 1,
			imageUrl: url[1],
			ingredients: [{ foodId: b.ref('food.id'), quantity: 1, servingUnit: 'g' }],
			steps: [
				{ text: '1', imageUrl: url[2] },
				{ text: '2', imageUrl: url[3] },
				{ text: '3', imageUrl: url[5] },
				{ text: '4', imageUrl: url[2] },
				{ text: '5', imageUrl: 'https://example.com/x.webp' }
			]
		}
	});
	const path = `/api/recipes/${recipe.ref('recipe.id')}`;
	await t.req(user, 'PATCH', path, {
		body: { imageUrl: url[4], steps: [{ text: '2', imageUrl: url[3] }] }
	});
	present();
	await t.req(user, 'PATCH', `/api/foods/${a.ref('food.id')}`, { body: { imageUrl: null } });
	present();
	await t.req(user, 'DELETE', path);
	present();
	await t.req(user, 'DELETE', `/api/foods/${b.ref('food.id')}`);
	present();
});
