import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenario, type Scenario, type User } from '../lib/scenario';
import type { UpstreamReply } from '../lib/upstream';

const offHost = 'world.openfoodfacts.org';
const swissHost = 'api.webapp.prod.blv.foodcase-services.com';

const product = (over: Record<string, unknown> = {}) => ({
	status: 1,
	product: {
		product_name: 'Nutella',
		brands: 'Ferrero',
		nutriscore_grade: 'e',
		nova_group: 4,
		additives_tags: ['en:e322'],
		ingredients_text: 'Zucker, Palmöl 🌰',
		image_front_url: 'https://images.openfoodfacts.org/images/products/301/front.jpg',
		categories_tags: ['en:spreads', 'en:sweet-spreads'],
		quantity: '400 g',
		serving_size: '15 g',
		nutriments: {
			'energy-kcal_100g': 539.456,
			proteins_100g: 6.3,
			carbohydrates_100g: 57.5,
			fat_100g: 30.9,
			fiber_100g: 0,
			sugars_100g: 56.3,
			salt_100g: 0.107,
			calcium_100g: 0.1234567
		},
		...over
	}
});

scenario(
	'adopt: a product of Open Food Facts',
	async (t) => {
		const user = await t.user({ empty: true });
		let answer: UpstreamReply = { json: product() };
		t.mock(offHost, () => answer);
		const save = (barcode: string, status: number, who: User | null = user) =>
			t.req(who, 'POST', `/api/openfoodfacts/${barcode}/save`, { status });

		await save('3017620422003', 201);
		// The user's own food is answered without asking again.
		await save('3017620422003', 200);
		t.upstreamCalls();
		await save('123', 400);
		await save('%203017620422003%20', 201);
		answer = { json: { status: 0 } };
		await save('40000000', 404);
		answer = { status: 404 };
		await save('40000001', 404);
		answer = { status: 503 };
		await save('40000002', 404);
		answer = { body: 'no json' };
		await save('40000003', 500);
		answer = { drop: true };
		await save('40000004', 404);
		answer = { json: { status: 1 } };
		await save('40000005', 404);
		// Products the food schema refuses.
		answer = { json: product({ product_name: '' }) };
		await save('40000006', 500);
		answer = { json: product({ product_name: 'x'.repeat(201) }) };
		await save('40000007', 500);
		answer = { json: product({ brands: 'x'.repeat(201) }) };
		await save('40000008', 500);
		answer = {
			json: {
				status: 1,
				product: { product_name: 'Nur Name' }
			}
		};
		await save('40000009', 201);
		await save('3017620422003', 401, null);
	},
	{ serial: true, refusals: true, profile: { name: 'adopt-off', env: {} } }
);

scenario(
	'adopt: two saves of one product at once',
	async (t) => {
		const user = await t.user({ empty: true });
		// Both have looked for the food before either has it; the first one to save wins.
		const asked = { ts: 0, go: 0 };
		t.mock(offHost, (call) => ({ json: product(), delayMs: asked[call.side]++ ? 1200 : 600 }));
		const save = (status: number) =>
			t.req(user, 'POST', '/api/openfoodfacts/3017620422003/save', { status });
		await Promise.all([save(201), Bun.sleep(200).then(() => save(409))]);
	},
	{ serial: true, refusals: true, profile: { name: 'adopt-off', env: {} } }
);

scenario(
	'adopt: the limit of product lookups',
	async (t) => {
		const user = await t.user({ empty: true });
		t.mock(offHost, () => ({ status: 404 }));
		for (let i = 0; i < 31; i++) {
			await t.req(user, 'POST', '/api/openfoodfacts/40000000/save', {
				status: i < 30 ? 404 : 429
			});
		}
	},
	{ serial: true, refusals: true, profile: { name: 'adopt-off', env: {} } }
);

const fixture = (name: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, '../../../tests/fixtures/swiss-foods', name), 'utf8')
	);

const egg = fixture('food-290-de.json');

/** The record of the Swiss database for a food id, its database id the same. */
const fakeSwiss = (t: Scenario, name: (id: number) => string, over: { down?: boolean } = {}) => {
	const state = { down: over.down ?? false };
	t.mock(swissHost, (call) => {
		const url = new URL(call.path, `https://${swissHost}`);
		const path = url.pathname.split('/BLV-api')[1];
		if (state.down) return { status: 503 };
		if (path === '/versiondb') return { json: fixture('versiondb.json') };
		const [, kind, id] = path.split('/');
		if (kind === 'food') {
			return { json: { ...egg, id: Number(id), foodid: Number(id), name: name(Number(id)) } };
		}
		return { json: Number(id) };
	});
	return state;
};

scenario(
	'adopt: a Swiss food',
	async (t) => {
		const user = await t.user({ empty: true });
		const german = await t.user({ empty: true });
		await t.sql(`UPDATE users SET locale = 'de' WHERE id = $1`, [german.id]);
		const names: Record<number, string> = { 41001: 'Ei, roh', 41002: 'x'.repeat(201) };
		const api = fakeSwiss(t, (id) => names[id] ?? `Ei ${id}`);
		const save = (
			id: number | string,
			status: number,
			who: User | null = user,
			query?: Record<string, string>
		) => t.req(who, 'POST', `/api/swiss-foods/${id}/save`, { status, query });

		await save(41001, 201);
		await save(41001, 200);
		await save(41001, 201, user, { lang: 'de' });
		await save(41001, 201, german);
		await save(41001, 200, german);
		// The user's two copies share a name, which leaves their order in a list open.
		await t.req(german, 'GET', '/api/foods');
		const matches = await t.sql(
			`SELECT f.user_id = $1 AS english, f.brand, m.swiss_food_id FROM swiss_food_matches m
			 JOIN foods f ON f.id = m.food_id WHERE f.user_id IN ($1, $2) ORDER BY 1, 2`,
			[user.id, german.id]
		);
		t.same('matches', matches.ts, matches.go);
		await save(41002, 500);
		await save('abc', 400);
		await save(41001, 400, user, { lang: 'fr' });
		await save(41001, 401, null);
		api.down = true;
		await save(41001, 200);
		await save(41999, 503);
	},
	{ serial: true, refusals: true, profile: { name: 'adopt-swiss', env: {} } }
);

scenario(
	'adopt: a Swiss food the database does not have, and the limit',
	async (t) => {
		const user = await t.user({ empty: true });
		t.mock(swissHost, (call) =>
			call.path.endsWith('versiondb') ? { json: fixture('versiondb.json') } : { status: 404 }
		);
		for (let i = 0; i < 31; i++) {
			await t.req(user, 'POST', '/api/swiss-foods/42001/save', { status: i < 30 ? 404 : 429 });
		}
	},
	{ serial: true, refusals: true, profile: { name: 'adopt-swiss-none', env: {} } }
);
