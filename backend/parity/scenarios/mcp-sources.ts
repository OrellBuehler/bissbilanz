import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const OFF = 'world.openfoodfacts.org';
const FDC = 'api.nal.usda.gov';
const BLV = 'api.webapp.prod.blv.foodcase-services.com';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

const fixture = (name: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, '../../../tests/fixtures/swiss-foods', name), 'utf8')
	);

const product = (name: string) => ({
	product_name: name,
	brands: 'Marke',
	nutriments: { 'energy-kcal_100g': 100, proteins_100g: 3, carbohydrates_100g: 10, fat_100g: 1 },
	categories_tags: ['en:yogurts'],
	serving_size: '150 g'
});

scenario(
	'mcp sources: barcodes and Open Food Facts',
	async (t) => {
		const user = await t.user();
		const client = await connected(t, user);
		t.mock(OFF, (call) => {
			if (call.path.includes('/search')) {
				const q = new URL(call.path, `https://${OFF}`).searchParams.get('search_terms');
				if (q === 'down') return { status: 503 };
				return {
					json: {
						count: 3,
						products: ['1', '2', '3'].map((n) => ({
							...product(`P${n}`),
							code: `400000000001${n}`
						}))
					}
				};
			}
			if (call.path.includes('4000000000017')) return { status: 404 };
			if (call.path.includes('4000000000024')) return { json: { status: 0 } };
			if (call.path.includes('4000000000031')) return { body: 'not json' };
			return { json: { status: 1, code: 'x', product: product('Gefunden') } };
		});
		for (const barcode of [
			'7610000000017',
			'4000000000055',
			'4000000000017',
			'4000000000024',
			'4000000000031',
			'12 34',
			'a?b=1',
			'a#b',
			'../x',
			'ä%41',
			'%zz',
			''
		]) {
			await client.call('find_food_by_barcode', { barcode });
		}
		for (const limit of [undefined, 1, 2.7, 0, -1, -10, 50]) {
			await client.call('search_openfoodfacts', { query: 'joghurt', limit });
		}
		await client.call('search_openfoodfacts', { query: '  Joghurt   ' });
		await client.call('search_openfoodfacts', { query: 'down' });
		await client.call('search_openfoodfacts', { query: 'down', limit: 1 });
		await client.call('search_openfoodfacts', { query: '' });
	},
	{ serial: true, profile: { name: 'mcp-off', env: {} } }
);

const fdcFood = (fdcId: number, description: string, dataType: string) => ({
	fdcId,
	description,
	dataType,
	foodNutrients: [
		{ nutrientId: 1008, unitName: 'KCAL', value: 52 },
		{ nutrientId: 1003, unitName: 'G', value: 0.3 },
		{ nutrientId: 1087, unitName: 'MG', value: 6 }
	]
});

scenario('mcp sources: nutrient database without a key', async (t) => {
	const user = await t.user({ empty: true });
	const client = await connected(t, user);
	await client.call('search_nutrient_database', { query: 'apple' });
	await client.call('search_nutrient_database', { query: '!!' });
	await client.call('search_nutrient_database', { query: '' });
});

scenario(
	'mcp sources: nutrient database',
	async (t) => {
		const user = await t.user({ empty: true });
		const client = await connected(t, user);
		t.mock(FDC, (call) => {
			const query = JSON.parse(call.body ?? '{}').query;
			if (query === 'nothing') return { json: { foods: [] } };
			if (query === 'bad') return { status: 400 };
			if (query === 'limited') return { status: 429, headers: { 'retry-after': '1' } };
			if (query === 'odd') return { json: { foods: 5 } };
			return {
				json: {
					foods: [
						fdcFood(2, 'Apple, branded', 'Survey (FNDDS)'),
						fdcFood(1, 'Apple, raw', 'Foundation'),
						fdcFood(3, 'Apple, other', 'Branded')
					]
				}
			};
		});
		for (const query of ['Apple', 'Apple', '"apple"', 'nothing', 'bad', 'odd', '!!', 'limited']) {
			await client.call('search_nutrient_database', { query });
		}
		await client.call('search_nutrient_database', { query: 'x'.repeat(201) });
	},
	{ serial: true, profile: { name: 'mcp-fdc', env: { FDC_API_KEY: 'fdc-test' } } }
);

scenario(
	'mcp sources: swiss food database',
	async (t) => {
		const user = await t.user({ empty: true });
		const german = await t.user({ empty: true });
		await t.sql(`update users set locale = 'de-CH' where id = $1`, [german.id]);
		const client = await connected(t, user);
		const deutsch = await connected(t, german);
		const eggs = fixture('foods-ei-de.json') as { id: number; foodid: number; foodName: string }[];
		const egg = fixture('food-290-de.json');
		let broken = false;
		t.mock(BLV, (call) => {
			const url = new URL(call.path, `https://${BLV}`);
			const path = url.pathname.split('/BLV-api')[1];
			if (path === '/versiondb') return { json: fixture('versiondb.json') };
			if (broken) return { status: 500 };
			if (path === '/foods') {
				return { json: url.searchParams.get('search') === 'zzz' ? [] : eggs };
			}
			const [, , id] = path.split('/');
			const found = eggs.find((e) => e.id === Number(id));
			return { json: { ...egg, id: Number(id), foodid: found?.foodid, name: found?.foodName } };
		});
		await client.call('search_swiss_food_database', { query: 'Ei' });
		await client.call('search_swiss_food_database', { query: 'Ei', language: 'de', limit: 1 });
		await deutsch.call('search_swiss_food_database', { query: 'ei', limit: 10 });
		await deutsch.call('search_swiss_food_database', { query: 'ei', language: 'en', limit: 2 });
		await client.call('search_swiss_food_database', { query: 'zzz' });
		await client.call('search_swiss_food_database', { query: '%' });
		await client.call('search_swiss_food_database', { query: 'a' });
		await client.call('search_swiss_food_database', { query: 'ei', limit: 11 });
		await client.call('search_swiss_food_database', { query: 'ei', language: 'fr' });
		broken = true;
		await client.call('search_swiss_food_database', { query: 'butter' });
	},
	{ serial: true, profile: { name: 'mcp-swiss', env: {} } }
);

scenario(
	'mcp sources: the search limit is shared with the route',
	async (t) => {
		const user = await t.user({ empty: true });
		const client = await connected(t, user);
		t.mock(OFF, () => ({ json: { count: 0, products: [] } }));
		for (let i = 0; i < 6; i++) {
			await client.call('search_openfoodfacts', { query: `tool ${i}` });
			await t.req(user, 'GET', `/api/openfoodfacts/search?q=route+${i}`);
		}
		await client.call('search_openfoodfacts', { query: 'tool 0' });
		await t.req(user, 'GET', '/api/openfoodfacts/search?q=tool+1');
		await client.call('search_openfoodfacts', { query: 'ROUTE  1' });
	},
	{ serial: true, profile: { name: 'mcp-off-limit', env: {} } }
);
