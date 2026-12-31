import { scenario } from '../lib/scenario';

const food = {
	name: 'Vollkornbrot',
	servingSize: 50,
	servingUnit: 'g',
	calories: 123.456,
	protein: 4.05,
	carbs: 21.25,
	fat: 1.15,
	fiber: 3.35
};

scenario('foods: read, list and search', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	for (const who of [user, empty]) {
		await t.req(who, 'GET', '/api/foods');
		await t.req(who, 'GET', '/api/foods/ids');
		await t.req(who, 'GET', '/api/foods/brands');
		await t.req(who, 'GET', '/api/foods/recent');
		await t.req(who, 'GET', '/api/foods/labels');
	}
	await t.req(user, 'GET', '/api/foods', { as: 'session' });
	await t.req(user, 'GET', `/api/foods/${user.ids.foodFull}`);
	await t.req(user, 'GET', `/api/foods/${user.ids.foodUnicode}`);
	await t.req(user, 'GET', `/api/foods/${user.ids.foodMax}`);
	await t.req(empty, 'GET', `/api/foods/${user.ids.foodFull}`, { status: 404 });
	await t.req(user, 'GET', '/api/foods/abc', { status: 400 });
	await t.req(null, 'GET', '/api/foods', { status: 401 });
	for (const q of [
		'skyr',
		'SKY',
		'sky',
		'skir natur',
		'Skyr Natrur',
		'emmi',
		'yogurt',
		'Yogurts',
		'cup',
		'dessert',
		'crème',
		'CRÈME BRÛLÉE',
		'焦糖',
		'🍮',
		'%',
		'_',
		'\\',
		'a%b_c\\d',
		'  brot  ',
		'   ',
		'',
		'ö',
		'café ñandú'
	]) {
		await t.req(user, 'GET', '/api/foods', { query: { q } });
		await t.req(user, 'GET', '/api/foods', { query: { q, limit: 2, offset: 1 } });
	}
	await t.req(user, 'GET', '/api/foods', { query: { q: 'a', unlabeled: 'true' } });
	for (const query of [
		{ limit: 1 },
		{ limit: 2, offset: 2 },
		{ offset: 100 },
		{ limit: '' },
		{ limit: 1000 },
		{ minLabels: 1 },
		{ minLabels: 2 },
		{ minLabels: 20 },
		{ unlabeled: 'true' },
		{ unlabeled: 'false' },
		{ barcode: '7610000000017' },
		{ barcode: '7610000000028' },
		{ barcode: '00000000' },
		{ barcode: '' }
	]) {
		await t.req(user, 'GET', '/api/foods', { query });
	}
	for (const query of [
		{ limit: 0 },
		{ limit: 1001 },
		{ limit: 'x' },
		{ offset: -1 },
		{ offset: 1.5 },
		{ minLabels: 0 },
		{ minLabels: '' },
		{ minLabels: 21 },
		{ barcode: '123' },
		{ barcode: 'abcdefgh' },
		{ after: 'nonsense' },
		{ after: 'x'.repeat(201) },
		{ modifiedSince: 'yesterday' },
		{ modifiedSince: '2026-03-01' }
	]) {
		await t.req(user, 'GET', '/api/foods', { query, status: 400 });
	}
	await t.req(user, 'GET', '/api/foods', { query: { offset: 1e20 }, status: 400 });
	await t.req(user, 'GET', '/api/foods', { query: { offset: 9007199254740991 } });
});

scenario('foods: delta pages', async (t) => {
	const user = await t.user();
	const first = await t.req(user, 'GET', '/api/foods', {
		query: { modifiedSince: '2026-03-01T10:00:00Z', limit: 2 },
		mask: ['nextCursor']
	});
	await t.req(user, 'GET', '/api/foods', {
		query: { after: first.ref('nextCursor'), limit: 3 },
		mask: ['nextCursor']
	});
	const cursor = (time: string, id: string) => Buffer.from(`${time}|${id}`).toString('base64url');
	await t.req(user, 'GET', '/api/foods', {
		query: { after: cursor('2026-03-01T10:00:02.000000Z', user.ids.foodUnicode) }
	});
	await t.req(user, 'GET', '/api/foods', {
		query: {
			after: cursor('2026-03-01T10:00:02.000000Z', user.ids.foodUnicode.toUpperCase()),
			modifiedSince: '2026-03-01T10:00:04+00:00',
			q: 'a'
		}
	});
	await t.req(user, 'GET', '/api/foods', {
		query: { modifiedSince: '2099-01-01T00:00:00+02:00' }
	});
	await t.req(user, 'GET', '/api/foods', {
		query: { after: cursor('2026-02-31T10:00:00.000000Z', user.ids.foodMin) },
		status: 500
	});
});

scenario('foods: create, update and delete', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const full = await t.req(user, 'POST', '/api/foods', {
		body: {
			...food,
			brand: ' Migros ',
			barcode: '7613000000001',
			isFavorite: 'yes',
			rating: '4',
			ratingNote: 'gut 👍',
			nutriScore: 'b',
			novaGroup: 3,
			additives: ['en:e300', 'a "b" \\c'],
			ingredientsText: 'Mehl,\nWasser',
			imageUrl: '/uploads/0f0f0f0f-0000.webp',
			sodium: '450.55',
			vitaminC: null,
			salt: 1.234567,
			categoriesTags: [],
			unknown: 1
		}
	});
	const id = full.ref('food.id');
	await t.req(user, 'POST', '/api/foods', { body: { ...food, barcode: '', brand: null } });
	await t.req(user, 'POST', '/api/foods', {
		body: { ...food, name: 'Zweites', barcode: '7613000000001' },
		status: 409
	});
	await t.req(other, 'POST', '/api/foods', { body: { ...food, barcode: '7613000000001' } });
	await t.req(user, 'POST', '/api/foods', {
		body: { ...food, name: 'offline' },
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }
	});
	for (const body of [
		{},
		[],
		null,
		{ ...food, name: '' },
		{ ...food, servingSize: 0 },
		{ ...food, servingUnit: 'litre' },
		{ ...food, calories: -1, imageUrl: '//evil', novaGroup: 5, rating: 6, nutriScore: 'f' }
	]) {
		await t.req(user, 'POST', '/api/foods', { body, status: 400 });
	}
	await t.req(user, 'POST', '/api/foods', { raw: '{', status: 400 });
	await t.req(user, 'POST', '/api/foods', { body: { ...food, calories: 1e39 }, status: 500 });
	await t.req(user, 'POST', '/api/foods', { body: { ...food, name: 'a\u0000b' }, status: 500 });

	for (const body of [
		{},
		{ name: 'Neu' },
		{ brand: null, rating: null, ratingNote: 'bleibt' },
		{ barcode: '7613000000001' },
		{ barcode: '7613000000002' },
		{ barcode: '' },
		{ barcode: null },
		{ imageUrl: '/uploads/0f0f0f0f-0001.webp' },
		{ imageUrl: 'https://images.openfoodfacts.org/x.jpg' },
		{ imageUrl: null, fiber: 0.05, categoriesTags: [] },
		{ isFavorite: false, additives: [], saturatedFat: '1' }
	]) {
		await t.req(user, 'PATCH', `/api/foods/${id}`, { body });
		await t.req(user, 'GET', `/api/foods/${id}`);
	}
	await t.req(user, 'PATCH', `/api/foods/${id}`, {
		body: { barcode: '7610000000017' },
		status: 409
	});
	await t.req(user, 'PATCH', `/api/foods/${id}`, { body: { calories: 'x' }, status: 400 });
	await t.req(other, 'PATCH', `/api/foods/${id}`, { body: { name: 'x' }, status: 404 });
	await t.req(user, 'PATCH', `/api/foods/${id.toString()}`, {
		body: { name: 'alt' },
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409
	});
	await t.req(user, 'PATCH', `/api/foods/${id}`, {
		body: { name: 'jetzt' },
		headers: { 'x-client-edited-at': '2099-01-01T00:00:00Z' }
	});
	await t.req(user, 'DELETE', `/api/foods/${id}`, {
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' },
		status: 409
	});
	await t.req(other, 'DELETE', `/api/foods/${id}`);
	await t.req(user, 'DELETE', `/api/foods/${id}`);
	await t.req(user, 'DELETE', `/api/foods/${id}`);
	await t.req(user, 'DELETE', `/api/foods/${t.id('missing')}`, {
		headers: { 'x-client-edited-at': '2026-01-01T00:00:00Z' }
	});
	await t.req(null, 'DELETE', `/api/foods/${id}`, { status: 401 });
});

scenario('foods: blocked deletes', async (t) => {
	const user = await t.user();
	const { ids } = user;
	for (const id of [ids.foodFull, ids.foodMin, ids.foodUnicode, ids.foodVitaminD, ids.foodMax]) {
		await t.req(user, 'GET', `/api/foods/${id}/usage`);
	}
	await t.req(user, 'GET', `/api/foods/${t.id('missing')}/usage`, { status: 404 });
	// Entries and recipes, the only ingredient of a recipe, and supplements.
	await t.req(user, 'DELETE', `/api/foods/${ids.foodFull}`, { status: 409 });
	await t.req(user, 'DELETE', `/api/foods/${ids.foodMin}`, { status: 409 });
	await t.req(user, 'DELETE', `/api/foods/${ids.foodMin}`, {
		query: { force: 'true' },
		status: 409
	});
	await t.req(user, 'DELETE', `/api/foods/${ids.foodVitaminD}`, {
		query: { force: 'true' },
		status: 409
	});
	await t.req(user, 'DELETE', `/api/foods/${ids.foodFull}`, {
		query: { force: '1' },
		status: 409
	});
	await t.req(user, 'DELETE', `/api/foods/${ids.foodFull}`, { query: { force: 'true' } });
	await t.req(user, 'GET', `/api/foods/${ids.foodFull}`, { status: 404 });
	await t.req(user, 'DELETE', `/api/foods/${ids.foodMax}`, { status: 409 });
	await t.req(user, 'DELETE', `/api/foods/${ids.foodDeleted}`);
});

scenario('foods: blocked by a supplement and a recipe at once', async (t) => {
	const user = await t.user();
	await t.sql(
		`INSERT INTO recipes (id, user_id, name, total_servings) VALUES ($1, $3, 'Zweites', 1), ($2, $3, 'Drittes', 1)`,
		[t.id('r1'), t.id('r2'), user.id]
	);
	await t.sql(
		`INSERT INTO recipe_ingredients (recipe_id, food_id, quantity, serving_unit, sort_order)
		 VALUES ($1, $3, 1, 'g', 0), ($2, $3, 1, 'g', 0), ($2, $3, 2, 'g', 1)`,
		[t.id('r1'), t.id('r2'), user.ids.foodMagnesium]
	);
	await t.req(user, 'DELETE', `/api/foods/${user.ids.foodMagnesium}`, { status: 409 });
	await t.req(user, 'GET', `/api/foods/${user.ids.foodMagnesium}/usage`);
});

scenario('foods: recent and brands', async (t) => {
	const user = await t.user();
	for (const [i, brand] of [
		'Migros',
		'migros ',
		'MIGROS',
		' Migros',
		'Coop',
		'coop',
		'  ',
		'',
		'Ä',
		'ä'
	].entries()) {
		await t.req(user, 'POST', '/api/foods', { body: { ...food, name: `B${i}`, brand } });
	}
	await t.req(user, 'GET', '/api/foods/brands');
	await t.req(user, 'GET', '/api/foods/recent');
	await t.req(user, 'POST', '/api/entries', {
		body: { foodId: user.ids.foodMax, mealType: 'lunch', servings: 2.55, date: '2026-04-01' }
	});
	await t.req(user, 'POST', '/api/entries', {
		body: { foodId: user.ids.foodVitaminD, mealType: 'lunch', servings: 1, date: '2026-04-01' }
	});
	await t.req(user, 'GET', '/api/foods/recent');
});

scenario('foods: batch actions', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const { ids } = user;
	const all = [ids.foodFull, ids.foodUnicode, ids.foodMax];
	const act = (body: unknown, status?: number) =>
		t.req(user, 'POST', '/api/foods/batch', { body, status });
	await act({
		ids: [...all, ids.foodMax, other.ids.foodMin, ids.foodVitaminD],
		action: 'favorite'
	});
	await act({ ids: all, action: 'unfavorite' });
	await act({ ids: [ids.foodFull.toUpperCase()], action: 'favorite' });
	await act({ ids: [t.id('none')], action: 'delete' });
	await act({ ids: all, action: 'add_labels', payload: { labels: ['Bread', 'snacks', 'ß'] } });
	await t.req(user, 'GET', '/api/foods', { query: { q: 'bread' } });
	await act({
		ids: all,
		action: 'remove_labels',
		payload: { labels: ['snack', 'cup', 'nothing'] }
	});
	await act({ ids: all, action: 'set_labels', payload: { labels: [] } });
	await act({ ids: all, action: 'set_labels', payload: { labels: ['jar', 'jars', 'tin can'] } });
	await t.req(user, 'GET', '/api/foods/labels');
	await act({ ids: [ids.foodMax, ids.foodFull, ids.foodMin, ids.foodDeleted], action: 'delete' });
	await act({ ids: [ids.foodFull, ids.foodMin], action: 'delete', payload: { force: true } });
	await t.req(user, 'GET', '/api/foods/ids');
	await act({ ids: [], action: 'delete' }, 400);
	await act({ ids: ['x'], action: 'delete' }, 400);
	await act({ ids: all, action: 'add_labels' }, 400);
	await act({ ids: all, action: 'set_labels', payload: {} }, 400);
	await act({ ids: all, action: 'explode' }, 400);
	await t.req(null, 'POST', '/api/foods/batch', { body: {}, status: 401 });
});

scenario('foods: signed out and malformed ids', async (t) => {
	const user = await t.user();
	const { foodFull, recipeFull, entryFood } = user.ids;
	for (const [method, path] of [
		['POST', '/api/foods'],
		['GET', '/api/foods/recent'],
		['GET', '/api/foods/ids'],
		['GET', '/api/foods/brands'],
		['GET', '/api/foods/labels'],
		['GET', `/api/foods/${foodFull}`],
		['PATCH', `/api/foods/${foodFull}`],
		['GET', `/api/foods/${foodFull}/usage`],
		['PUT', `/api/foods/${foodFull}/labels`],
		['GET', `/api/recipes/${recipeFull}`],
		['PATCH', `/api/recipes/${recipeFull}`],
		['GET', `/api/recipes/${recipeFull}/usage`],
		['PUT', `/api/recipes/${recipeFull}/labels`],
		['PATCH', `/api/entries/${entryFood}`],
		['GET', '/api/entries/range']
	]) {
		await t.req(null, method, path, { body: method === 'GET' ? undefined : {}, status: 401 });
	}
	for (const path of ['/api/foods/x/labels', '/api/recipes/x/labels']) {
		await t.req(user, 'GET', path, { status: 400 });
	}
	await t.req(user, 'GET', '/api/foods/abc/usage', { status: 400 });
});

const refused = {
	name: 'x',
	servingSize: 100,
	servingUnit: 'g',
	calories: 1,
	protein: 1,
	carbs: 1,
	fat: 1,
	fiber: 1
};

scenario('foods: failed writes that mention the barcode', async (t) => {
	const user = await t.user();
	const post = (body: Record<string, unknown>, status: number) =>
		t.req(user, 'POST', '/api/foods', { body: { ...refused, ...body }, status });
	await post({ barcode: '40000001', name: 'has it' }, 201);
	await post({ barcode: '40000001', name: 'unique constraint', calories: 1e39 }, 409);
	await post({ barcode: '40000002', name: 'unique constraint', calories: 1e39 }, 409);
	await post({ barcode: '40000002', brand: 'a unique constraint\u0000' }, 409);
	await post({ barcode: 'unique constraint\u0000' }, 409);
	await post({ name: 'unique constraint', calories: 1e39 }, 500);
	await post({ barcode: '', name: 'unique constraint', calories: 1e39 }, 500);
	await post({ barcode: '40000002', name: 'Unique Constraint barcode', calories: 1e39 }, 500);
	await post({ barcode: '40000002', additives: ['unique constraint'], calories: 1e39 }, 409);
	const path = `/api/foods/${user.ids.foodFull}`;
	await t.req(user, 'PATCH', path, {
		body: { barcode: '40000001', ratingNote: 'unique constraint', calories: 1e39 },
		status: 409
	});
	await t.req(user, 'PATCH', path, {
		body: { ratingNote: 'unique constraint', calories: 1e39 },
		status: 500
	});
});

scenario(
	'foods: a batch delete the database refuses',
	async (t) => {
		const user = await t.user();
		await t.sql(`CREATE OR REPLACE FUNCTION parity_refuse_delete() RETURNS trigger LANGUAGE plpgsql
			AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$`);
		await t.sql(`CREATE TRIGGER parity_refuse BEFORE DELETE ON foods FOR EACH ROW
			WHEN (OLD.name = 'parity refuses this') EXECUTE FUNCTION parity_refuse_delete()`);
		try {
			const created = await t.req(user, 'POST', '/api/foods', {
				body: { ...refused, name: 'parity refuses this' }
			});
			const id = created.ref('food.id');
			await t.req(user, 'POST', '/api/foods/batch', {
				body: { action: 'delete', ids: [id], payload: { force: true } }
			});
			await t.req(user, 'DELETE', `/api/foods/${id}`, { query: { force: true }, status: 500 });
		} finally {
			await t.sql(`DROP TRIGGER parity_refuse ON foods`);
			await t.sql(`DROP FUNCTION parity_refuse_delete()`);
		}
	},
	{ serial: true }
);
