import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';

const base = {
	servingSize: 100,
	servingUnit: 'g',
	calories: 100,
	protein: 10,
	carbs: 10,
	fat: 2,
	fiber: 1
};

const create = async (t: Scenario, user: User, over: Record<string, unknown>) => {
	const step = await t.req(user, 'POST', '/api/foods', {
		body: { ...base, ...over },
		status: 201
	});
	const upper = () =>
		t.refOf({
			ts: String(step.ts.json.food.id).toUpperCase(),
			go: String(step.go.json.food.id).toUpperCase()
		});
	return { id: step.ref('food.id'), upper };
};

const merge = (t: Scenario, user: User | null, body: unknown, o: RequestOptions = {}) =>
	t.req(user, 'POST', '/api/foods/merge', { body, ...o });

const picture = async (color: string) =>
	new File(
		[
			await sharp({ create: { width: 40, height: 30, channels: 3, background: color } })
				.png()
				.toBuffer()
		],
		'a.png',
		{ type: 'image/png' }
	);

const upload = async (t: Scenario, user: User, color: string) => {
	const file = await picture(color);
	const step = await t.req(user, 'POST', '/api/images/upload', {
		raw: () => {
			const data = new FormData();
			data.append('image', file);
			return data;
		},
		status: 201
	});
	const names = [step.ts, step.go].map(({ json }) =>
		basename((json as { imageUrl: string }).imageUrl)
	);
	return { url: step.ref('imageUrl'), names };
};

const files = (t: Scenario, uploaded: { names: string[] }[]) =>
	t.same(
		'files left',
		uploaded.map(({ names }) => existsSync(join(t.uploads.ts, names[0]))),
		uploaded.map(({ names }) => existsSync(join(t.uploads.go, names[1])))
	);

scenario(
	'merge: seeded foods with entries, ingredients, plans and labels',
	async (t) => {
		const user = await t.user();
		const { ids } = user;
		await t.req(user, 'GET', '/api/foods/duplicates');
		// Millilitres and cups into grams: entries and ingredients are rescaled.
		await merge(t, user, { keeperId: ids.foodFull, sourceIds: [ids.foodMin, ids.foodUnicode] });
		await t.compareRows();
		await merge(t, user, {
			keeperId: ids.foodFull,
			sourceIds: [ids.foodMax, ids.foodDeleted, ids.foodDeleted]
		});
		await merge(t, user, { keeperId: ids.foodVitaminD, sourceIds: [ids.foodMagnesium] });
		await t.req(user, 'GET', `/api/recipes/${ids.recipeFull}`);
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-02' } });
	},
	{ anyOrder: true }
);

scenario('merge: servings in every pair of units', async (t) => {
	const servings: [number, string][] = [
		[30, 'g'],
		[1.5, 'kg'],
		[2, 'oz'],
		[0.7, 'lb'],
		[250, 'ml'],
		[33, 'cl'],
		[0.5, 'l'],
		[7, 'fl_oz'],
		[1, 'cup'],
		[2, 'tbsp'],
		[3, 'tsp']
	];
	for (const [servingSize, servingUnit] of [servings[0], servings[2], servings[5], servings[8]]) {
		const user = await t.user({ empty: true });
		const keeper = await create(t, user, { name: servingUnit, servingSize, servingUnit });
		const sources = [];
		for (const [size, unit] of servings) {
			const source = await create(t, user, { name: unit, servingSize: size, servingUnit: unit });
			sources.push(source.id);
			await t.req(user, 'POST', '/api/entries', {
				body: { foodId: source.id, date: '2026-03-02', mealType: 'Lunch', servings: 1.3 },
				status: 201
			});
			await t.req(user, 'POST', '/api/recipes', {
				body: {
					name: unit,
					totalServings: 2,
					ingredients: [{ foodId: source.id, quantity: 1.7, servingUnit: unit }]
				},
				status: 201
			});
		}
		await merge(t, user, { keeperId: keeper.id, sourceIds: sources });
		await t.compareRows();
	}
});

scenario(
	'merge: keeper wins, sources fill, overrides win',
	async (t) => {
		const user = await t.user({ empty: true });
		const keeper = await create(t, user, { name: 'Keeper', additives: [], ingredientsText: '  ' });
		const one = await create(t, user, {
			name: 'One',
			brand: 'Marke',
			barcode: '7610000001000',
			rating: 3,
			ratingNote: 'gut',
			isFavorite: true,
			sodium: 12,
			salt: 0,
			additives: ['en:e1'],
			nutriScore: 'b',
			novaGroup: 3,
			ingredientsText: 'Zutaten',
			imageUrl: 'https://example.com/a.png',
			servingSize: 30
		});
		const two = await create(t, user, {
			name: 'Two',
			brand: 'Andere',
			rating: 5,
			sodium: 99,
			potassium: 7,
			servingSize: 2,
			servingUnit: 'oz'
		});
		for (const [food, servings] of [
			[one, 2],
			[two, 3]
		] as const) {
			await t.req(user, 'POST', '/api/entries', {
				body: { foodId: food.id, date: '2026-03-02', mealType: 'Lunch', servings },
				status: 201
			});
		}
		await merge(t, user, { keeperId: keeper.id, sourceIds: [one.id, two.id] });
		await t.compareRows();

		const rated = await create(t, user, { name: 'Rated', ratingNote: 'nur Notiz' });
		const other = await create(t, user, {
			name: 'Other',
			rating: 1,
			barcode: '7610000002000',
			isFavorite: false
		});
		await merge(t, user, {
			keeperId: rated.id,
			sourceIds: [other.id],
			overrides: {
				name: 'Neu 🥣',
				brand: null,
				barcode: '',
				servingSize: '50',
				servingUnit: 'ml',
				calories: null,
				rating: null,
				isFavorite: 'yes',
				sodium: null,
				categoriesTags: ['en:x'],
				unknown: 1
			}
		});

		// A barcode another food has.
		await create(t, user, { name: 'Taken', barcode: '7610000003000' });
		const a = await create(t, user, { name: 'A' });
		const b = await create(t, user, { name: 'B' });
		await merge(
			t,
			user,
			{ keeperId: a.id, sourceIds: [b.id], overrides: { barcode: '7610000003000' } },
			{ status: 409 }
		);
		// The keeper takes a source's barcode.
		const c = await create(t, user, { name: 'C', barcode: '7610000004000' });
		await merge(t, user, { keeperId: a.id, sourceIds: [c.id] });
		await t.req(user, 'GET', '/api/foods');
	},
	{ refusals: true }
);

scenario(
	'merge: refusals',
	async (t) => {
		const user = await t.user({ empty: true });
		const stranger = await t.user();
		const a = await create(t, user, { name: 'A' });
		const b = await create(t, user, { name: 'B' });
		const unknown = t.id('nobody');
		await merge(t, user, { keeperId: a.id, sourceIds: [a.id] });
		await merge(t, user, { keeperId: a.id, sourceIds: [b.id, a.id] });
		await merge(t, user, { keeperId: a.id, sourceIds: [] });
		await merge(t, user, { keeperId: a.id, sourceIds: [unknown] });
		await merge(t, user, { keeperId: unknown, sourceIds: [a.id] });
		await merge(t, user, { keeperId: a.id, sourceIds: [stranger.ids.foodFull] });
		await merge(t, user, { keeperId: 'x', sourceIds: ['y'] });
		await merge(t, user, {
			keeperId: a.id,
			sourceIds: [b.id],
			overrides: { name: '', calories: -1 }
		});
		await merge(t, user, {});
		await merge(t, user, []);
		await t.req(user, 'POST', '/api/foods/merge', {
			raw: '{',
			headers: { 'content-type': 'application/json' }
		});
		await merge(t, null, {}, { status: 401 });
		// Ids in capitals are found by the database but not matched.
		await merge(t, user, { keeperId: a.upper(), sourceIds: [b.id] }, { status: 404 });
		await merge(t, user, { keeperId: a.id, sourceIds: [a.upper()] }, { status: 404 });
		await merge(t, user, { keeperId: a.id, sourceIds: [b.upper()] }, { status: 500 });
		const c = await create(t, user, { name: 'C' });
		await merge(t, user, { keeperId: a.id, sourceIds: [c.id, b.upper()] });
		await t.req(user, 'GET', '/api/foods');
	},
	{ refusals: true }
);

scenario('merge: pictures that are dropped are removed', async (t) => {
	const user = await t.user({ empty: true });
	const one = await upload(t, user, '#f00');
	const two = await upload(t, user, '#0f0');
	const three = await upload(t, user, '#00f');
	const a = await create(t, user, { name: 'A', imageUrl: one.url });
	const b = await create(t, user, { name: 'B', imageUrl: two.url });
	const c = await create(t, user, { name: 'C', imageUrl: two.url });
	await merge(t, user, { keeperId: a.id, sourceIds: [b.id, c.id] });
	await t.compareRows();
	const d = await create(t, user, { name: 'D' });
	await merge(t, user, { keeperId: a.id, sourceIds: [d.id], overrides: { imageUrl: three.url } });
	files(t, [one, two, three]);
});

scenario('merge: every table that refers to a food, and a shared picture', async (t) => {
	const user = await t.user({ empty: true });
	const image = await upload(t, user, '#f00');
	await create(t, user, { name: 'Keeper', isFavorite: true });
	await create(t, user, {
		name: 'Source',
		servingSize: 1,
		servingUnit: 'cup',
		imageUrl: image.url,
		isFavorite: true
	});
	await create(t, user, { name: 'Sharer', imageUrl: image.url });
	const keeperId = t.id('k');
	const sourceId = t.id('s');
	await t.sql(`UPDATE foods SET id = $1 WHERE user_id = $2 AND name = 'Keeper'`, [
		keeperId,
		user.id
	]);
	await t.sql(`UPDATE foods SET id = $1 WHERE user_id = $2 AND name = 'Source'`, [
		sourceId,
		user.id
	]);
	const recipe = t.id('r');
	await t.sql(`INSERT INTO recipes (id, user_id, name, total_servings) VALUES ($1, $2, 'R', 2)`, [
		recipe,
		user.id
	]);
	for (const [i, food, unit] of [
		[0, keeperId, 'g'],
		[1, sourceId, 'cup'],
		[2, sourceId, 'g']
	] as const) {
		await t.sql(
			`INSERT INTO recipe_ingredients (id, recipe_id, food_id, quantity, serving_unit, sort_order)
			 VALUES ($1, $2, $3, 1.5, $4, $5)`,
			[t.id(`i${i}`), recipe, food, unit, i]
		);
	}
	const supplement = t.id('supp');
	await t.sql(
		`INSERT INTO supplements (id, user_id, name, schedule_type) VALUES ($1, $2, 'S', 'daily')`,
		[supplement, user.id]
	);
	for (const [i, food] of [keeperId, sourceId].entries()) {
		await t.sql(
			`INSERT INTO supplement_ingredients (id, supplement_id, food_id, servings, sort_order)
			 VALUES ($1, $2, $3, 2, $4)`,
			[t.id(`si${i}`), supplement, food, i]
		);
	}
	for (const [i, cooked] of [null, 4].entries()) {
		await t.sql(
			`INSERT INTO planned_meals (id, user_id, date, meal_type, food_id, servings, cooked_servings)
			 VALUES ($1, $2, '2026-03-02', 'Lunch', $3, 2, $4)`,
			[t.id(`p${i}`), user.id, sourceId, cooked]
		);
	}
	await t.sql(`INSERT INTO swiss_food_matches (food_id, swiss_food_id) VALUES ($1, 5)`, [sourceId]);
	await t.req(user, 'POST', '/api/foods/merge', {
		body: { keeperId, sourceIds: [sourceId], overrides: {} }
	});
	await t.compareRows();
	files(t, [image]);
	await t.req(user, 'GET', '/api/foods');
});

const duplicate = async (t: Scenario, user: User, rows: [string, object?][]) => {
	await t.req(user, 'POST', '/api/foods/bulk', {
		raw: () => {
			const data = new FormData();
			const foods = rows.map(([name, over], i) => ({
				id: t.id(`duplicate-${i}`),
				...base,
				name,
				...over
			}));
			data.append('foods', JSON.stringify(foods));
			return data;
		}
	});
};

scenario('duplicates: barcode, name and brand, similar', async (t) => {
	const user = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/foods/duplicates');
	await duplicate(t, user, [
		['Müllermilch Schoko', { brand: 'Müller', barcode: '4025500000011' }],
		['Muellermilch Schoko', { brand: 'Müllermilch' }],
		['MÜLLERMILCH  SCHOKO', { brand: 'müller', calories: 300 }],
		['Cola', { barcode: '012345678905', servingUnit: 'ml' }],
		['Coca Cola', { barcode: '0012345678905', servingUnit: 'ml' }],
		['Banane', { barcode: '4000000000017' }],
		['Schraubenzieher', { barcode: '04000000000017', calories: 5, protein: 0 }],
		['Hackfleisch', { barcode: '2012345678901' }],
		['Hackfleisch', { barcode: '2012345678918' }],
		['Joghurt', { brand: 'Emmi', barcode: '7610000000017' }],
		['Joghurt', { brand: 'Emmi', barcode: '7610000000024' }],
		['joghurt', { brand: 'EMMI' }],
		['Apfelmus fein', { calories: 80, protein: 0.3, carbs: 18, fat: 0.1 }],
		['Apfelmus feinn', { calories: 160, protein: 0.6, carbs: 36, fat: 0.2, servingSize: 200 }],
		[
			'Apfelmus fein!',
			{ calories: 800, protein: 3, carbs: 180, fat: 1, servingSize: 1, servingUnit: 'kg' }
		],
		['Orangensaft', { servingUnit: 'ml' }],
		['Orangensaft', { servingUnit: 'g' }]
	]);
	await t.req(user, 'GET', '/api/foods/duplicates');
	await t.req(user, 'GET', '/api/foods/duplicates', { as: 'session' });
});

scenario(
	'duplicates: signed out',
	async (t) => {
		await t.req(null, 'GET', '/api/foods/duplicates', { status: 401 });
	},
	{ refusals: true }
);

const bulk = (
	t: Scenario,
	user: User | null,
	foods: unknown,
	images: Record<string, File | string> = {},
	o: RequestOptions = {}
) =>
	t.req(user, 'POST', '/api/foods/bulk', {
		status: 200,
		raw: () => {
			const data = new FormData();
			if (foods !== undefined) {
				if (foods instanceof Blob) data.append('foods', foods, 'foods.json');
				else data.append('foods', typeof foods === 'string' ? foods : JSON.stringify(foods));
			}
			for (const [key, value] of Object.entries(images)) data.append(key, value);
			return data;
		},
		...o
	});

const item = (t: Scenario, name: string, over: object = {}) => ({
	id: t.id(name),
	...base,
	name,
	...over
});

scenario(
	'bulk: create, repeat, conflicts, labels and pictures',
	async (t) => {
		const user = await t.user({ empty: true });
		const stranger = await t.user({ empty: true });
		const red = await picture('#f00');
		const big = new File([new Uint8Array(200 * 1024 + 1)], 'big.png', { type: 'image/png' });
		const broken = new File(['nonsense'], 'broken.png', { type: 'image/png' });
		const text = new File(['x'], 'x.txt', { type: 'text/plain' });
		await bulk(t, user, [item(t, 'taken', { barcode: '7610000000090' })], {}, { status: 200 });
		await bulk(t, stranger, [item(t, 'foreign')], {}, { status: 200 });

		const list = [
			item(t, 'plain', { barcode: '' }),
			item(t, 'labelled', {
				labels: ['Bananas', 'banana', 'Glass'],
				categoriesTags: ['en:sweet-spreads', 'en:spreads', 'en:bananas'],
				imageUrl: 'https://example.com/x.png'
			}),
			item(t, 'picture', { barcode: '7610000000091', imageUrl: '/uploads/nope.webp' }),
			item(t, 'too-big'),
			item(t, 'broken'),
			item(t, 'text'),
			item(t, 'same-barcode', { barcode: '7610000000091' }),
			item(t, 'taken-barcode', { barcode: '7610000000090' }),
			item(t, 'foreign'),
			item(t, 'taken'),
			item(t, 'plain'),
			{ ...item(t, 'x'), id: t.id('x').toUpperCase() },
			{ ...item(t, 'x'), name: 'x again' },
			{ id: t.id('invalid'), name: '', servingUnit: 'stone', calories: -1, additives: [1, 2] },
			{ id: t.id('invalid-2'), ...base, name: 'y', labels: [''] }
		];
		const images = () => ({
			[`image.${t.id('picture')}`]: red,
			[`image.${t.id('labelled').toUpperCase()}`]: red,
			[`image.${t.id('too-big')}`]: big,
			[`image.${t.id('broken')}`]: broken,
			[`image.${t.id('text')}`]: text,
			[`image.${t.id('plain')}`]: 'a text, not a file',
			[`image.${t.id('nobody')}`]: red,
			other: red
		});
		await bulk(t, user, list, images());
		await t.compareRows();
		await bulk(t, user, list, images(), { note: 'again' });
		await bulk(
			t,
			user,
			new Blob([JSON.stringify([item(t, 'from a file')])]),
			{},
			{
				headers: { 'x-client-edited-at': '2026-01-02T03:04:05.000Z' }
			}
		);
		await bulk(t, user, [item(t, 'all invalid', { calories: 'x' })]);

		// Over the quota, a food is created without its picture.
		for (const [i, size] of [2_000_000_000, 2_000_000_000, 1_368_709_100].entries()) {
			await t.sql(`INSERT INTO uploads (filename, user_id, size_bytes) VALUES ($1, $2, $3)`, [
				`${t.id(`huge-${i}`)}.webp`,
				user.id,
				size
			]);
		}
		await bulk(t, user, [item(t, 'quota')], { [`image.${t.id('quota')}`]: red });
		await t.req(user, 'GET', '/api/foods');
	},
	{ refusals: true }
);

scenario(
	'bulk: a row the database refuses, and rows another request takes first',
	async (t) => {
		const user = await t.user({ empty: true });
		const stranger = await t.user({ empty: true });
		const red = await picture('#f00');
		await bulk(
			t,
			user,
			[item(t, 'nul', { name: 'a\u0000b' })],
			{ [`image.${t.id('nul')}`]: red },
			{ status: 500 }
		);
		// What another request does between the lookups and the insert.
		await t.sql(
			`CREATE FUNCTION parity_race() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
				IF NEW.name = 'race barcode' THEN RETURN NULL; END IF;
				IF NEW.name = 'race foreign' THEN NEW.user_id := '${stranger.id}'; END IF;
				INSERT INTO foods VALUES (NEW.*);
				IF NEW.name = 'race foreign' THEN RETURN NULL; END IF;
				RETURN NEW;
			END $$`
		);
		await t.sql(
			`CREATE TRIGGER parity_race BEFORE INSERT ON foods FOR EACH ROW
			 WHEN (NEW.name LIKE 'race %') EXECUTE FUNCTION parity_race()`
		);
		await bulk(
			t,
			user,
			[item(t, 'race own'), item(t, 'race foreign'), item(t, 'race barcode'), item(t, 'unraced')],
			{ [`image.${t.id('race own')}`]: red, [`image.${t.id('unraced')}`]: red }
		);
		await t.sql(`DROP TRIGGER parity_race ON foods`);
		await t.sql(`DROP FUNCTION parity_race`);

		await bulk(t, user, [
			item(t, 'keeper', { labels: ['banana', 'fruit'] }),
			item(t, 'source', { labels: ['banana', 'yellow'] })
		]);
		await merge(t, user, { keeperId: t.id('keeper'), sourceIds: [t.id('source')] });
		await t.req(user, 'GET', '/api/foods');
	},
	{ serial: true, refusals: true }
);

scenario(
	'bulk: refusals',
	async (t) => {
		const user = await t.user({ empty: true });
		const status = { status: 400 };
		await bulk(t, user, undefined, {}, status);
		await bulk(t, user, 'not json', {}, status);
		await bulk(t, user, '{}', {}, status);
		await bulk(t, user, [], {}, status);
		await bulk(
			t,
			user,
			Array.from({ length: 201 }, () => ({})),
			{},
			status
		);
		for (const bad of [[null], [5], ['x'], [[]], [{}], [{ id: 5 }], [{ id: 'abc' }]]) {
			await bulk(t, user, bad, {}, status);
		}
		await bulk(t, user, [item(t, 'fine'), { id: 'no' }], {}, status);
		await t.req(user, 'POST', '/api/foods/bulk', { body: { foods: [] }, ...status });
		await t.req(user, 'POST', '/api/foods/bulk', status);
		await t.req(user, 'POST', '/api/foods/bulk', {
			raw: 'foods=%5B%5D',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			...status
		});
		await bulk(t, null, [], {}, { status: 401 });
	},
	{ refusals: true }
);

scenario(
	'bulk: thirty requests a minute',
	async (t) => {
		const user = await t.user({ empty: true });
		for (let i = 0; i < 31; i++) await bulk(t, user, [], {}, { status: i < 30 ? 400 : 429 });
	},
	{ serial: true, refusals: true }
);
