import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenario, type Scenario, type User } from '../lib/scenario';
import type { UpstreamReply } from '../lib/upstream';

const offHost = 'world.openfoodfacts.org';
const swissHost = 'api.webapp.prod.blv.foodcase-services.com';

const found = (over: Record<string, unknown> = {}): UpstreamReply => ({
	json: {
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
			nutriments: {
				'energy-kcal_100g': 539,
				sugars_100g: 56.3,
				salt_100g: 0.107,
				sodium_100g: 0,
				calcium_100g: 0.1234567,
				iron_100g: 0,
				'saturated-fat_100g': 0
			},
			...over
		}
	}
});
const unknown: UpstreamReply = { json: { status: 0 } };
const invalid: UpstreamReply = { json: {} };

const off = (t: Scenario, answer: (code: string) => UpstreamReply | Promise<UpstreamReply>) =>
	t.mock(offHost, (call) => answer(/\/product\/(\d+)/.exec(call.path)![1]));

const base = {
	servingSize: 100,
	servingUnit: 'g',
	calories: 140,
	protein: 12.6,
	carbs: 0.3,
	fat: 9.8,
	fiber: 0
};

/** Foods with ids of the scenario, so that a run takes them in one order on both sides. */
const make = async (t: Scenario, user: User, foods: [number, object][]) => {
	const items = foods.map(([n, over]) => ({
		id: `${String(n).padStart(8, '0')}${t.id('food').slice(8)}`,
		name: `Food ${n}`,
		...base,
		...over
	}));
	for (const item of items) await t.sql('SELECT $1::text', [item.id]);
	await t.req(user, 'POST', '/api/foods/bulk', {
		raw: () => {
			const data = new FormData();
			data.append('foods', JSON.stringify(items));
			return data;
		}
	});
	return items.map((item) => item.id);
};

const enrich = (t: Scenario, user: User | null, id: string, status?: number) =>
	t.req(user, 'POST', `/api/foods/${id}/enrich`, { status });

const status = (t: Scenario, user: User) => t.req(user, 'GET', '/api/foods/enrichment');
const start = (t: Scenario, user: User) =>
	t.req(user, 'POST', '/api/foods/enrichment', { status: 202 });

const reached = (t: Scenario, user: User, condition: string, timeoutMs?: number) =>
	t.until(
		condition,
		`SELECT 1 FROM food_enrichment_jobs WHERE user_id = $1 AND ${condition}`,
		[user.id],
		timeoutMs
	);

const matches = async (t: Scenario, user: User) => {
	const rows = await t.sql(
		`SELECT m.food_id::text, m.swiss_food_id FROM swiss_food_matches m
		 JOIN foods f ON f.id = m.food_id WHERE f.user_id = $1 ORDER BY 1`,
		[user.id]
	);
	t.same('swiss matches', rows.ts, rows.go);
};

scenario(
	'enrich: one food from Open Food Facts',
	async (t) => {
		const user = await t.user({ empty: true });
		const codes = Array.from({ length: 9 }, (_, i) => `761000000${String(i).padStart(4, '0')}`);
		const answers: Record<string, UpstreamReply> = {
			[codes[0]]: found(),
			[codes[1]]: unknown,
			[codes[2]]: invalid,
			[codes[3]]: { status: 503, headers: { 'retry-after': '120' } },
			[codes[4]]: { status: 429, headers: { 'retry-after': '0' } },
			[codes[5]]: { body: 'no json' },
			[codes[6]]: { status: 404 },
			[codes[7]]: found({
				nutriscore_grade: null,
				nova_group: null,
				additives_tags: [],
				ingredients_text: ' ',
				image_front_url: 'https://image.migros.ch/a.jpg',
				nutriments: {}
			}),
			[codes[8]]: { drop: true }
		};
		off(t, (code) => answers[code]);
		const ids = await make(t, user, [
			[1, { barcode: codes[0], servingSize: 15, sugar: 3 }],
			[2, { barcode: codes[1] }],
			[3, { barcode: codes[2] }],
			[4, { barcode: codes[3] }],
			[5, { barcode: codes[4] }],
			[6, { barcode: codes[5] }],
			[7, { barcode: codes[6], servingUnit: 'cup' }],
			[8, { barcode: codes[7] }],
			[9, { barcode: codes[8] }],
			[10, {}],
			[11, { barcode: '   ' }],
			[12, { barcode: 'ABC-123' }]
		]);
		await enrich(t, user, ids[0]);
		await enrich(t, user, ids[0]);
		await enrich(t, user, ids[1]);
		await enrich(t, user, ids[2], 502);
		await enrich(t, user, ids[3], 503);
		await enrich(t, user, ids[4], 503);
		await enrich(t, user, ids[5], 503);
		await enrich(t, user, ids[6]);
		await enrich(t, user, ids[7]);
		await enrich(t, user, ids[8], 503);
		await enrich(t, user, ids[9], 400);
		await enrich(t, user, ids[10], 400);
		await enrich(t, user, ids[11]);
		await enrich(t, user, t.id('nobody'), 404);
		await enrich(t, user, 'abc', 400);
		await enrich(t, null, ids[0], 401);
		// Only new categories: seeded labels count as a change, user labels stay.
		answers[codes[0]] = found({ categories_tags: ['en:hazelnut-spreads'] });
		await enrich(t, user, ids[0]);
		await t.req(user, 'PUT', `/api/foods/${ids[1]}/labels`, { body: { labels: ['mine'] } });
		answers[codes[1]] = found({ image_front_url: null });
		await enrich(t, user, ids[1]);
		await t.req(user, 'GET', '/api/foods');
		for (let i = 0; i < 16; i++) await enrich(t, user, ids[9], 400);
		for (let i = 0; i < 17; i++) await enrich(t, user, ids[1], i < 13 ? 200 : undefined);
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-one', env: {} } }
);

scenario(
	'enrich: a food that changes or goes during the lookup',
	async (t) => {
		const user = await t.user({ empty: true });
		const codes = ['7610000001000', '7610000001001', '7610000001002', '7610000001003'];
		let waiting: (() => Promise<void>) | undefined;
		const answers: Record<string, UpstreamReply> = {
			[codes[0]]: found(),
			[codes[1]]: unknown,
			[codes[2]]: found(),
			[codes[3]]: unknown
		};
		off(t, async (code) => {
			await waiting?.();
			return answers[code];
		});
		const ids = await make(
			t,
			user,
			codes.map((barcode, i) => [i + 1, { barcode }])
		);
		const during = async (i: number, sql: string, expected: number) => {
			// Each side asks once; the statement runs on its own database before the answer.
			waiting = async () => {
				await Bun.sleep(300);
			};
			const request = enrich(t, user, ids[i], expected);
			await Bun.sleep(100);
			await t.sql(sql, [ids[i]]);
			await request;
		};
		await during(0, `UPDATE foods SET barcode = NULL WHERE id = $1`, 409);
		await during(1, `UPDATE foods SET barcode = '7610000001009' WHERE id = $1`, 409);
		await during(2, `DELETE FROM foods WHERE id = $1`, 404);
		await during(3, `DELETE FROM foods WHERE id = $1`, 404);
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-one', env: {} } }
);

const fixture = (name: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, '../../../tests/fixtures/swiss-foods', name), 'utf8')
	);

const egg = fixture('food-290-de.json');

/** Records are named after their id: each name has hits of its own. */
const swiss = (t: Scenario, hits: Record<string, [number, string][]>, down: () => boolean) => {
	const names = new Map(Object.values(hits).flat());
	t.mock(swissHost, (call) => {
		const url = new URL(call.path, `https://${swissHost}`);
		const path = url.pathname.split('/BLV-api')[1];
		if (path === '/versiondb') return { json: fixture('versiondb.json') };
		if (down()) return { status: 503 };
		if (path === '/foods') {
			const list = hits[url.searchParams.get('search')!] ?? [];
			return {
				json: list.map(([id, foodName]) => ({
					id,
					foodid: id,
					foodName,
					generic: true,
					categoryNames: 'Eier'
				}))
			};
		}
		const [, , id] = path.split('/');
		return { json: { ...egg, id: Number(id), foodid: Number(id), name: names.get(Number(id)) } };
	});
};

const eggs: Record<string, [number, string][]> = {
	zweiei: [
		[51001, 'Zweiei, ganz, roh'],
		[51002, 'Zweiei, ganz, gekocht']
	],
	dotter: [
		[51003, 'Dotter, gekocht'],
		[51004, 'Dotter, gebraten']
	],
	schale: [[51005, 'Schale']]
};

scenario(
	'enrichment: a run over barcode and generic foods',
	async (t) => {
		const user = await t.user({ empty: true });
		await t.sql(`UPDATE users SET locale = 'de' WHERE id = $1`, [user.id]);
		off(t, async (code) => {
			if (code !== '7610000002000') return unknown;
			await Bun.sleep(400);
			return found();
		});
		swiss(t, eggs, () => false);
		await status(t, user);
		await make(t, user, [
			[1, { barcode: '7610000002000' }],
			[2, { name: 'Zweiei' }],
			// Two records as good as each other, then one that does not agree.
			[3, { name: 'Dotter' }],
			[4, { name: 'Schale', calories: 900 }],
			[5, { barcode: '7610000002001' }],
			[6, { name: 'Unbekannt' }],
			[7, { barcode: 'not-a-code' }],
			[8, { name: 'Zweiei', brand: 'Migros' }],
			[9, { name: 'Zweiei', servingUnit: 'ml' }],
			[
				10,
				{
					name: 'Zweiei',
					brand: ' Schweizer Nährwertdatenbank, BLV ',
					servingSize: 50,
					calories: 70,
					protein: 6.3,
					carbs: 0.15,
					fat: 4.9,
					sodium: 1
				}
			]
		]);
		await status(t, user);
		await start(t, user);
		// A second start finds the run on its way.
		await Bun.sleep(200);
		await start(t, user);
		await reached(t, user, `state = 'completed'`, 15_000);
		await status(t, user);
		await matches(t, user);
		await t.req(user, 'GET', '/api/foods');
		// Nothing left to do.
		await start(t, user);
		await reached(t, user, `state = 'completed'`);
		await status(t, user);
		await t.req(user, 'DELETE', '/api/foods/enrichment');
		await t.req(null, 'GET', '/api/foods/enrichment', { status: 401 });
		await t.req(null, 'POST', '/api/foods/enrichment', { status: 401 });
		await t.req(null, 'DELETE', '/api/foods/enrichment', { status: 401 });
		for (let i = 0; i < 9; i++) {
			await t.req(user, 'DELETE', '/api/foods/enrichment', { status: i < 6 ? 200 : 429 });
		}
		await t.req(user, 'POST', '/api/foods/enrichment', { status: 429 });
		// The Swiss records of one food are fetched two at a time.
		t.upstreamCalls(undefined, { unordered: true });
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-run', env: {} } }
);

scenario(
	'enrichment: a run fails after five failures in a row',
	async (t) => {
		const user = await t.user({ empty: true });
		off(t, (code) => (code.endsWith('1') ? unknown : invalid));
		await make(
			t,
			user,
			Array.from({ length: 8 }, (_, i) => [
				i + 1,
				{ barcode: `76100000030${String(i).padStart(2, '0')}` }
			])
		);
		await start(t, user);
		await reached(t, user, `state = 'failed'`, 15_000);
		await status(t, user);
		t.upstreamCalls();
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-fail', env: {} } }
);

scenario(
	'enrichment: a retry after a refusal, and a cancel while waiting',
	async (t) => {
		const user = await t.user({ empty: true });
		// One refusal for each side.
		const refused = new Set<string>();
		t.mock(offHost, (call) => {
			if (refused.has(call.side)) return found({});
			refused.add(call.side);
			return { status: 429, headers: { 'retry-after': '1' } };
		});
		await make(t, user, [
			[1, { barcode: '7610000004001' }],
			[2, { barcode: '7610000004002' }]
		]);
		await start(t, user);
		await reached(t, user, `processed = 1`, 15_000);
		await t.req(user, 'DELETE', '/api/foods/enrichment');
		await reached(t, user, `state = 'cancelled' AND lease_owner IS NULL`);
		await status(t, user);
		// Started again, the cancelled job begins anew.
		await start(t, user);
		await reached(t, user, `state = 'completed'`, 15_000);
		await status(t, user);
		t.upstreamCalls();
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-retry', env: {} } }
);

scenario(
	'enrichment: the run goes on without the Swiss database',
	async (t) => {
		const user = await t.user({ empty: true });
		off(t, () => unknown);
		let down = true;
		swiss(t, { halbei: [[52001, 'Halbei']] }, () => down);
		await make(t, user, [
			[1, { name: 'Halbei' }],
			[2, { name: 'Halbei zwei' }],
			[3, { barcode: '7610000005003' }]
		]);
		await start(t, user);
		await reached(t, user, `state = 'completed'`, 15_000);
		await status(t, user);
		await matches(t, user);
		down = false;
		t.upstreamCalls();
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-down', env: {} } }
);

scenario(
	'enrichment: foods that change or go while the Swiss database is asked',
	async (t) => {
		const user = await t.user({ empty: true });
		const hit = (name: string, id: number): [string, [number, string][]] => [
			name.toLowerCase(),
			[[id, name]]
		];
		const hits = Object.fromEntries([
			hit('Umbenannt', 53001),
			hit('Schwerer', 53002),
			hit('Verschwunden', 53003),
			hit('Gestreift', 53004),
			hit('Zweimal', 53005),
			hit('Ausfall', 53006)
		]);
		const names = new Map(Object.values(hits).flat());
		let slow = 0;
		t.mock(swissHost, async (call) => {
			const url = new URL(call.path, `https://${swissHost}`);
			const path = url.pathname.split('/BLV-api')[1];
			if (path === '/versiondb') return { json: fixture('versiondb.json') };
			if (path === '/foods') {
				await Bun.sleep(slow);
				const list = hits[url.searchParams.get('search')!] ?? [];
				return {
					json: list.map(([id, foodName]) => ({
						id,
						foodid: id,
						foodName,
						generic: true,
						categoryNames: 'Eier'
					}))
				};
			}
			const id = Number(path.split('/')[2]);
			if (id === 53006) return { status: 500 };
			// One record without its vitamin B12, so that its food stays due.
			const values = egg.values.filter(
				(value: { component: { code: string } }) =>
					id !== 53005 || value.component.code !== 'VITB12'
			);
			return { json: { ...egg, id, foodid: id, name: names.get(id), values } };
		});

		let n = 0;
		const run = async (name: string, sql?: string) => {
			const [id] = await make(t, user, [[++n, { name }]]);
			// The worker waits out its spacing before it reads the food.
			await Bun.sleep(1100);
			slow = sql ? 800 : 0;
			await start(t, user);
			if (sql) {
				await Bun.sleep(300);
				await t.sql(sql, [id]);
			}
			await reached(t, user, `state = 'completed'`, 15_000);
			await status(t, user);
			return id;
		};
		await run('Niemand', `DELETE FROM foods WHERE id = $1`);
		await run(
			'Umbenannt',
			`UPDATE foods SET name = 'Anders', server_modified_at = now() WHERE id = $1`
		);
		await run(
			'Schwerer',
			`UPDATE foods SET calories = 900, server_modified_at = now() WHERE id = $1`
		);
		await run('Verschwunden', `DELETE FROM foods WHERE id = $1`);
		await run('Gestreift', `UPDATE foods SET fiber = 1, server_modified_at = now() WHERE id = $1`);
		const twice = await run('Zweimal');
		await t.sql(`DELETE FROM swiss_food_matches WHERE food_id = $1`, [twice]);
		await start(t, user);
		await reached(t, user, `state = 'completed'`, 15_000);
		await run('Ausfall');
		await matches(t, user);
		await t.req(user, 'GET', '/api/foods');
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-swiss-edge', env: {} } }
);

scenario(
	'enrichment: a cancel during a lookup, a food that cannot be written and a run that breaks',
	async (t) => {
		const user = await t.user({ empty: true });
		let slow = 1500;
		off(t, async (code) => {
			await Bun.sleep(slow);
			return found(code.endsWith('2') ? { ingredients_text: 'Salz\u0000' } : {});
		});
		await make(t, user, [[1, { barcode: '7610000006001' }]]);
		await start(t, user);
		await Bun.sleep(200);
		await t.req(user, 'DELETE', '/api/foods/enrichment');
		await reached(t, user, `state = 'cancelled' AND lease_owner IS NULL`, 15_000);
		await status(t, user);

		slow = 0;
		const [, broken] = await make(t, user, [
			[2, { barcode: '7610000006002' }],
			[3, { barcode: '7610000006003' }]
		]);
		await t.sql(
			`CREATE FUNCTION parity_break_run() RETURNS trigger LANGUAGE plpgsql AS
			 $$ BEGIN RAISE EXCEPTION 'broken'; END $$`
		);
		await t.sql(
			`CREATE TRIGGER parity_break_run BEFORE UPDATE ON food_enrichment_jobs FOR EACH ROW
			 WHEN (NEW.cursor = '${broken}' AND NEW.state = 'running')
			 EXECUTE FUNCTION parity_break_run()`
		);
		await start(t, user);
		await reached(t, user, `state = 'failed'`, 15_000);
		await status(t, user);
		await t.sql(`DROP TRIGGER parity_break_run ON food_enrichment_jobs`);
		await t.sql(`DROP FUNCTION parity_break_run`);
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-break', env: {} } }
);

scenario(
	'enrichment: a food and a comparison that cannot be written',
	async (t) => {
		const user = await t.user({ empty: true });
		off(t, () => found());
		const [broken] = await make(t, user, [
			[2, { barcode: '7610000009401' }],
			[3, { barcode: '7610000009402' }]
		]);
		await t.sql(
			`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, barcode)
			 VALUES ($1, $2, 'generic', 100, 'ml', 1, 1, 1, 1, 1, NULL), ($3, $2, 'generic two', 100, 'g', 1, 1, 1, 1, 1, NULL)`,
			[`00000008${t.id('food').slice(8)}`, user.id, `00000009${t.id('food').slice(8)}`]
		);
		await t.sql(
			`CREATE FUNCTION parity_break_food() RETURNS trigger LANGUAGE plpgsql AS
			 $$ BEGIN RAISE EXCEPTION 'broken'; END $$`
		);
		await t.sql(
			`CREATE TRIGGER parity_break_food BEFORE UPDATE ON foods FOR EACH ROW
			 WHEN (NEW.id = '${broken}') EXECUTE FUNCTION parity_break_food()`
		);
		await t.sql(
			`CREATE TRIGGER parity_break_match BEFORE INSERT ON swiss_food_matches FOR EACH ROW
			 WHEN (NEW.food_id = '00000009${t.id('food').slice(8)}') EXECUTE FUNCTION parity_break_food()`
		);
		t.mock(swissHost, (call) =>
			call.path.endsWith('versiondb') ? { json: fixture('versiondb.json') } : { json: [] }
		);
		await t.req(user, 'POST', '/api/foods/enrichment', { status: 202 });
		await reached(t, user, `state = 'completed'`, 15_000);
		await t.req(user, 'GET', '/api/foods/enrichment');
		await t.compareRows();
		await t.sql(`DROP TRIGGER parity_break_food ON foods`);
		await t.sql(`DROP TRIGGER parity_break_match ON swiss_food_matches`);
		await t.sql(`DROP FUNCTION parity_break_food`);
	},
	{ serial: true, refusals: true, profile: { name: 'enrich-break', env: {} } }
);
