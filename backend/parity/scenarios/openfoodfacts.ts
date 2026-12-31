import { scenario } from '../lib/scenario';

const host = 'world.openfoodfacts.org';

const nutriments = {
	'energy-kcal_100g': 539,
	proteins_100g: 6.3,
	carbohydrates_100g: '57.5',
	fat_100g: 30.9,
	fiber_100g: 0,
	sugars_100g: 56.3,
	'saturated-fat_100g': '10.6 g',
	sodium_100g: 0,
	salt_100g: 0.107,
	calcium_100g: 0.1234567,
	iron_100g: -1,
	'vitamin-d_100g': 1e-7,
	'vitamin-c_100g': 'n/a',
	cholesterol_100g: 0,
	potassium_100g: null,
	magnesium_100g: { value: 1 },
	zinc_100g: 1e9,
	alcohol_100g: 250,
	caffeine_100g: '1e400'
};

const product = (over: Record<string, unknown> = {}) => ({
	product_name: 'Nutella',
	brands: 'Ferrero',
	nutriscore_grade: 'e',
	nova_group: 4,
	additives_tags: ['en:e322', 'en:e476'],
	ingredients_text: 'Zucker, Palmöl, HASELNÜSSE 🌰',
	image_front_url: 'https://images.openfoodfacts.org/images/products/301/front.jpg',
	categories_tags: ['en:spreads', 'en:sweet-spreads'],
	quantity: ' 400 g ',
	serving_size: '15 g',
	nutriments,
	...over
});

const shapes: unknown[] = [
	product(),
	{},
	product({
		product_name: 12,
		brands: null,
		nutriscore_grade: 'E',
		nova_group: '3',
		additives_tags: 'en:e322',
		ingredients_text: null,
		image_front_url: 'not a url',
		categories_tags: [1, null, '', 'a\u0000b', 'x'.repeat(201), 'x'.repeat(200)],
		quantity: '   ',
		serving_size: 3,
		nutriments: []
	}),
	product({
		product_name: 'a\u0000'.repeat(600),
		brands: '🥣'.repeat(400),
		nova_group: true,
		additives_tags: Array.from({ length: 130 }, (_, i) => `en:e${i}`),
		ingredients_text: 'ä'.repeat(10001),
		image_front_url: '  HTTPS://Example.com/a b\t\n.jpg  ',
		quantity: 'q'.repeat(150),
		nutriments: 'none'
	}),
	product({ nova_group: [2], nutriscore_grade: null, image_front_url: 'mailto:a@b.ch' }),
	product({ nova_group: 2.5, image_front_url: `https://example.com/${'a'.repeat(1990)}` }),
	product({ nova_group: null, nutriments: { salt_100g: 0, sodium_100g: 0.4 } }),
	product({ nova_group: 0, nutriments: { salt_100g: '0.04', sodium_100g: 0 } }),
	product({ nova_group: '', nutriments: { 'energy-kcal_100g': 1001, fat_100g: 101 } })
];

scenario(
	'open food facts: barcode',
	async (t) => {
		const user = await t.user({ empty: true });
		let answer: object = {};
		t.mock(host, () => answer);
		let code = 7610000000000;
		const ask = async (next: object, status?: number) => {
			answer = next;
			await t.req(user, 'GET', `/api/openfoodfacts/${code++}`, { status });
		};

		for (const shape of shapes) await ask({ json: { status: 1, product: shape } });
		await ask({ json: { status: 0, status_verbose: 'product not found' } }, 404);
		await ask({ json: { status: '1', product: product() } }, 404);
		await ask({ json: { status: 1 } }, 404);
		await ask({ json: { status: 1, product: [] } }, 404);
		await ask({ json: [] }, 404);
		await ask({ body: '{"status":1e999}' }, 404);
		await ask({ status: 404, json: { status: 0 } }, 404);
		await ask({ status: 503, body: 'busy' }, 404);
		await ask({ status: 200, body: '<html>', headers: { 'content-type': 'text/html' } }, 500);
		await ask({ body: '\ufeff{"status":1,"product":{"product_name":"BOM"}}' });

		await t.req(user, 'GET', '/api/openfoodfacts/123', { status: 400 });
		await t.req(user, 'GET', '/api/openfoodfacts/abcdefgh', { status: 400 });
		await t.req(null, 'GET', '/api/openfoodfacts/7610000000000', { status: 401 });
	},
	{ serial: true, refusals: true }
);

const hits = (...names: unknown[]) => ({
	json: {
		count: names.length,
		products: names.map((name, i) => ({
			...product({ product_name: name }),
			code: i === 2 ? 'abc' : i === 3 ? 761 : `761000000001${i}`
		}))
	}
});

scenario(
	'open food facts: search',
	async (t) => {
		const user = await t.user({ empty: true });
		let answer: object = hits('Nutella', '', 'bad code', 'number code', 'Nutella B', 'Nutella C');
		t.mock(host, () => answer);
		const search = (query: Record<string, string | number>, note?: string) =>
			t.req(user, 'GET', '/api/openfoodfacts/search', { query, note });

		await search({});
		await search({ q: ' a ' });
		await search({ q: '  Nutella   B-ready  ' });
		await search({ q: 'nutella b-READY' }, 'cached');
		for (const limit of ['', '0', '-3', '2.7', '100', 'abc', 'Infinity', '0x2'])
			await search({ q: 'nutella b-ready', limit });
		answer = { json: { products: [product()] } };
		await search({ q: 'zuger kirschtorte & co = 100%' }, 'no code field');
		answer = { json: { products: ['x'] } };
		await search({ q: 'wrong shape' });
		await search({ q: 'wrong shape' }, 'the empty answer is kept');
		answer = { body: 'no json' };
		await search({ q: 'no json' });
		answer = { status: 404, body: '' };
		await search({ q: 'not there' });
		answer = hits('After');
		await search({ q: 'not there' }, 'a refusal is not kept, a 404 does not pause');
		answer = { status: 429, headers: { 'retry-after': '120' }, body: '' };
		await search({ q: 'too many' });
		answer = hits('Never');
		await search({ q: 'paused' });
		await search({ q: 'nutella b-ready' }, 'still cached while paused');
		await t.req(null, 'GET', '/api/openfoodfacts/search', { query: { q: 'x' }, status: 401 });
	},
	{ serial: true, profile: { name: 'off-search', env: {} } }
);

scenario(
	'open food facts: searches a minute',
	async (t) => {
		const user = await t.user({ empty: true });
		t.mock(host, () => hits('One'));
		for (let i = 0; i < 12; i++)
			await t.req(user, 'GET', '/api/openfoodfacts/search', { query: { q: `minute ${i}` } });
		await t.req(user, 'GET', '/api/openfoodfacts/search', { query: { q: 'minute 0' } });
		for (let i = 0; i < 20; i++)
			await t.req(user, 'GET', '/api/openfoodfacts/search', {
				query: { q: 'minute 0' },
				status: i < 17 ? 200 : 429
			});
	},
	{ serial: true, profile: { name: 'off-limit', env: {} }, refusals: true }
);
