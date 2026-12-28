import sharp from 'sharp';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('mcp recipes: list, get, create and usage', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const bare = await connected(t, empty);
	const { recipeFull, recipeHalf, foodFull, foodMin } = user.ids;
	for (const c of [client, bare]) {
		await c.call('list_recipes');
		await c.read('recipes://list');
	}
	for (const query of ['', 'a', 'soup', '%', 'zzz']) await client.call('list_recipes', { query });
	for (const recipeId of [recipeFull, recipeHalf, NOBODY, 'nope']) {
		await client.call('get_recipe', { recipeId });
	}
	await stranger.call('get_recipe', { recipeId: recipeFull });
	await client.read(`recipe://${recipeFull}`);
	await client.read('recipe://nope');

	const oat = { foodId: foodFull, quantity: 100, servingUnit: 'g' };
	const water = { foodId: foodMin, quantity: 1.5, servingUnit: 'l' };
	const made = await client.call('create_recipe', {
		name: ' Porridge ',
		totalServings: 3,
		ingredients: [oat, water],
		isFavorite: true,
		rating: 5,
		ratingNote: 'x',
		imageUrl: '/uploads/a.webp',
		cookedWeight: 900,
		steps: [
			{ text: 'Kochen' },
			{ text: 'Essen', imageUrl: null },
			{ text: 'x', imageUrl: '/uploads/b.webp' }
		]
	});
	const id = made.ref('recipeId');
	await client.call('get_recipe', { recipeId: id });
	await client.call('create_recipe', { name: 'none', totalServings: 1 });
	await client.call('create_recipe', { name: 'none', totalServings: 1, includeRecipes: [] });
	await client.call('create_recipe', { name: 'none', totalServings: 1, ingredients: [] });
	for (const includeRecipes of [
		[{ recipeId: id, servings: 1 }],
		[
			{ recipeId: id, grams: '150' },
			{ recipeId: recipeHalf, servings: 0.3 }
		],
		[{ recipeId: recipeHalf, grams: 100 }],
		[{ recipeId: NOBODY, servings: 1 }],
		[{ recipeId: id, servings: 1, grams: 1 }],
		[{ recipeId: id }],
		[{ recipeId: id, servings: -1 }],
		Array.from({ length: 20 }, () => ({ recipeId: id, servings: 1 }))
	]) {
		await client.call('create_recipe', { name: 'Box', totalServings: 2, includeRecipes });
		await client.call('create_recipe', {
			name: 'Box plus',
			totalServings: 2,
			ingredients: [oat],
			includeRecipes
		});
	}
	await client.call('create_recipe', {
		name: 'full',
		totalServings: 1,
		ingredients: Array.from({ length: 99 }, () => oat),
		includeRecipes: [{ recipeId: id, servings: 1 }]
	});
	await stranger.call('create_recipe', {
		name: 'theirs',
		totalServings: 1,
		includeRecipes: [{ recipeId: id, servings: 1 }]
	});
	await stranger.call('create_recipe', { name: 'theirs', totalServings: 1, ingredients: [oat] });
	await client.call('create_recipe', {
		name: 'unit',
		totalServings: 1,
		ingredients: [{ ...oat, servingUnit: 'ml' }]
	});

	for (const [date, mealType] of [
		['2026-03-02', 'Lunch'],
		['2026-03-01', 'Dinner']
	]) {
		await t.req(user, 'POST', '/api/entries', {
			body: { recipeId: id, mealType, servings: 1.5, date }
		});
	}
	for (const recipeId of [id, recipeFull, NOBODY]) {
		await client.call('get_recipe_usage', { recipeId });
	}
	await client.call('get_recipe_usage', { recipeId: id, limit: 1 });
	await client.call('get_recipe_usage', { recipeId: 'nope' });
	await stranger.call('get_recipe_usage', { recipeId: id });
});

scenario('mcp recipes: update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const { recipeFull, recipeHalf, foodFull, foodMin } = user.ids;
	const oat = { foodId: foodFull, quantity: 100, servingUnit: 'g' };
	await client.call('update_recipe', { recipeId: recipeFull, name: 'Neu', cookedWeight: null });
	await client.call('update_recipe', { recipeId: recipeFull });
	await client.call('update_recipe', { recipeId: recipeFull, ingredients: [oat], steps: [] });
	await client.call('update_recipe', {
		recipeId: recipeFull,
		includeRecipes: [{ recipeId: recipeHalf, servings: 1 }]
	});
	await client.call('update_recipe', {
		recipeId: recipeFull,
		ingredients: [oat],
		includeRecipes: [{ recipeId: recipeHalf, servings: 1 }]
	});
	await client.call('update_recipe', { recipeId: recipeFull, includeRecipes: [] });
	await client.call('update_recipe', {
		recipeId: NOBODY,
		includeRecipes: [{ recipeId: recipeHalf, servings: 1 }]
	});
	await client.call('update_recipe', { recipeId: NOBODY, name: 'x' });
	await stranger.call('update_recipe', { recipeId: recipeFull, name: 'x' });
	await client.call('update_recipe', {
		recipeId: recipeFull,
		ingredients: [{ ...oat, foodId: NOBODY }]
	});
	await client.call('update_recipe', {
		recipeId: recipeFull,
		ingredients: [{ foodId: foodMin, quantity: 1, servingUnit: 'g' }]
	});
	await client.call('update_recipe', { recipeId: recipeFull, ingredients: [] });
	await client.call('update_recipe', { recipeId: 'nope', name: 'x' });
	await client.call('get_recipe', { recipeId: recipeFull });

	await stranger.call('delete_recipe', { recipeId: recipeFull });
	await client.call('delete_recipe', { recipeId: NOBODY });
	await client.call('delete_recipe', { recipeId: 'nope' });
	await client.call('delete_recipe', { recipeId: recipeFull });
	await client.call('delete_recipe', { recipeId: recipeFull, force: false });
	await client.call('delete_recipe', { recipeId: recipeFull, force: true });
	await client.call('delete_recipe', { recipeId: recipeHalf });
});

const LINK = 'https://bilder.example/';
const HOST = 'bilder.example';

const images = async (t: Scenario) => {
	const png = await sharp({
		create: { width: 1500, height: 900, channels: 3, background: '#336699' }
	})
		.png()
		.toBuffer();
	t.mock(HOST, (call) => {
		const name = call.path.split('?')[0];
		if (name === '/missing.png') return { status: 404 };
		if (name === '/broken.png') {
			return { headers: { 'content-type': 'image/png' }, body: png.subarray(0, 40) };
		}
		if (name === '/noise.png') {
			return { headers: { 'content-type': 'image/png' }, body: png.subarray(0, 8) };
		}
		if (name === '/page') return { headers: { 'content-type': 'text/html' }, body: '<p>' };
		return { headers: { 'content-type': 'image/png' }, body: png };
	});
};

const files = async (t: Scenario, user: User) => {
	const { ts, go } = await t.sql(
		'select count(*)::int as uploads, sum(size_bytes)::int as bytes from uploads where user_id = $1',
		[user.id]
	);
	t.same('uploads', ts, go);
};

scenario(
	'mcp recipes: step images are downloaded',
	async (t) => {
		const user = await t.user();
		const client = await connected(t, user);
		await images(t);
		const oat = { foodId: user.ids.foodFull, quantity: 100, servingUnit: 'g' };
		const steps = [
			{ text: 'eins', imageUrl: `${LINK}a.png` },
			{ text: 'zwei', imageUrl: `${LINK}a.png` },
			{ text: 'drei' },
			{ text: 'vier', imageUrl: `${LINK}b.png?x=1` }
		];
		const made = await client.call('create_recipe', {
			name: 'Bilder',
			totalServings: 1,
			ingredients: [oat],
			steps
		});
		const id = made.ref('recipeId');
		await files(t, user);
		const got = await client.call('get_recipe', { recipeId: id });
		const kept = got.ref('steps.0.imageUrl');
		await client.call('update_recipe', {
			recipeId: id,
			steps: [
				{ text: 'alt', imageUrl: kept },
				{ text: 'neu', imageUrl: `${LINK}c.png` }
			]
		});
		await files(t, user);
		for (const imageUrl of [
			`${LINK}missing.png`,
			`${LINK}broken.png`,
			`${LINK}noise.png`,
			`${LINK}page`,
			'http://bilder.example/a.png',
			'https://127.0.0.1/a.png',
			'https://bilder.example:8443/a.png',
			'https://user:pw@bilder.example/a.png',
			'https://'
		]) {
			await client.call('create_recipe', {
				name: 'kaputt',
				totalServings: 1,
				ingredients: [oat],
				steps: [
					{ text: 'ok', imageUrl: `${LINK}a.png` },
					{ text: 'nicht', imageUrl }
				]
			});
			await client.call('update_recipe', { recipeId: id, steps: [{ text: 'x', imageUrl }] });
		}
		await client.call('create_recipe', {
			name: 'viele',
			totalServings: 1,
			ingredients: [oat],
			steps: Array.from({ length: 21 }, (_, i) => ({ text: 's', imageUrl: `${LINK}${i}.png` }))
		});
		// The images are made, then the write fails.
		await client.call('create_recipe', {
			name: 'fremd',
			totalServings: 1,
			ingredients: [{ ...oat, foodId: NOBODY }],
			steps: [{ text: 's', imageUrl: `${LINK}a.png` }]
		});
		await client.call('update_recipe', {
			recipeId: id,
			ingredients: [{ ...oat, foodId: NOBODY }],
			steps: [{ text: 's', imageUrl: `${LINK}d.png` }]
		});
		await client.call('update_recipe', {
			recipeId: NOBODY,
			steps: [{ text: 's', imageUrl: `${LINK}d.png` }]
		});
		await files(t, user);
		await client.call('delete_recipe', { recipeId: id });
		await files(t, user);
	},
	{ serial: true }
);

scenario('mcp recipes: the first refused step link is reported', async (t) => {
	const user = await t.user();
	const client = await connected(t, user);
	const oat = { foodId: user.ids.foodFull, quantity: 100, servingUnit: 'g' };
	for (let i = 0; i < 8; i++) {
		await client.call('create_recipe', {
			name: 'kaputt',
			totalServings: 1,
			ingredients: [oat],
			steps: [
				{ text: '1', imageUrl: 'http://a.example/1.png' },
				{ text: '2', imageUrl: 'https://127.0.0.1/2.png' },
				{ text: '3', imageUrl: 'http://c.example/3.png' },
				{ text: '4', imageUrl: 'https://localhost/4.png' }
			]
		});
	}
});

scenario(
	'mcp recipes: redirects and size of step images',
	async (t) => {
		const user = await t.user();
		const client = await connected(t, user);
		const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } })
			.png()
			.toBuffer();
		t.mock(HOST, (call) => {
			const to = (location: string) => ({ status: 302, headers: { location } });
			switch (call.path) {
				case '/private':
					return to('https://127.0.0.1/x.png');
				case '/plain':
					return to('http://bilder.example/a.png');
				case '/loop':
					return to('/loop');
				case '/none':
					return { status: 302 };
				case '/bad':
					return to('https://[');
				case '/ok':
					return to('a.png');
				case '/big':
					return {
						headers: { 'content-type': 'image/png' },
						body: Buffer.concat([png, Buffer.alloc(11 * 1024 * 1024)])
					};
			}
			return { headers: { 'content-type': 'image/png' }, body: png };
		});
		for (const path of ['private', 'plain', 'loop', 'none', 'bad', 'ok', 'big']) {
			await client.call('create_recipe', {
				name: path,
				totalServings: 1,
				ingredients: [{ foodId: user.ids.foodFull, quantity: 100, servingUnit: 'g' }],
				steps: [{ text: 'x', imageUrl: LINK + path }]
			});
		}
		await client.call('create_recipe', {
			name: 'gross',
			totalServings: 1,
			ingredients: [{ foodId: user.ids.foodFull, quantity: 100, servingUnit: 'g' }],
			steps: [{ text: 'x', imageUrl: 'HTTPS://BILDER.example/a.png' }]
		});
	},
	{ serial: true }
);

scenario('mcp recipes: updating parts of a recipe', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const { recipeFull, recipeHalf, foodFull } = user.ids;
	for (const patch of [
		{},
		{ name: 'neu' },
		{ cookedWeight: 500 },
		{ cookedWeight: null },
		{ imageUrl: null },
		{ rating: null },
		{ steps: [] },
		{ includeRecipes: [] },
		{ includeRecipes: [{ recipeId: recipeHalf, servings: 1e-9 }] },
		{ includeRecipes: [{ recipeId: recipeFull, servings: 1 }] },
		{ includeRecipes: [{ recipeId: recipeHalf, grams: 1e308 }], cookedWeight: 1 },
		{ includeRecipes: [{ recipeId: recipeFull.toUpperCase(), servings: 1 }] },
		{
			ingredients: [{ foodId: foodFull.toUpperCase(), quantity: 1, servingUnit: 'kg' }],
			includeRecipes: [{ recipeId: NOBODY, servings: 1 }]
		},
		{ ingredients: [{ foodId: foodFull, quantity: 1, servingUnit: 'ml' }] },
		{ totalServings: 1e-300 }
	]) {
		for (const recipeId of [recipeFull, NOBODY]) {
			await client.call('update_recipe', { recipeId, ...patch });
		}
		await client.call('get_recipe', { recipeId: recipeFull });
		await stranger.call('update_recipe', { recipeId: recipeFull, ...patch });
	}
	const many = Array.from({ length: 100 }, () => ({
		foodId: foodFull,
		quantity: 1,
		servingUnit: 'g'
	}));
	await client.call('create_recipe', {
		name: 'voll',
		totalServings: 1,
		ingredients: many,
		includeRecipes: [{ recipeId: recipeHalf, servings: 1 }]
	});
});
