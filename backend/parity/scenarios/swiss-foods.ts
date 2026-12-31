import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenario, type Scenario, type User } from '../lib/scenario';
import type { UpstreamReply } from '../lib/upstream';

const host = 'api.webapp.prod.blv.foodcase-services.com';
const fixture = (name: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, '../../../tests/fixtures/swiss-foods', name), 'utf8')
	);

const eggs = fixture('foods-ei-de.json') as { id: number; foodid: number; foodName: string }[];
const egg = fixture('food-290-de.json');
const milk = fixture('food-milk-en.json');

const row = (id: number, foodid: number, foodName: string, over: object = {}) => ({
	id,
	foodid,
	foodName,
	generic: true,
	categoryNames: 'Eier',
	...over
});

type Fake = {
	version: UpstreamReply;
	search: (query: URLSearchParams) => UpstreamReply;
	detail: (dbid: number, lang: string) => UpstreamReply;
	dbid: (foodId: number) => UpstreamReply;
};

const record = (dbid: number, over: object = {}) => {
	const found = eggs.find((e) => e.id === dbid);
	return { json: { ...egg, id: dbid, foodid: found?.foodid, name: found?.foodName, ...over } };
};

const fake = (t: Scenario, over: Partial<Fake> = {}) => {
	const api: Fake = {
		version: { json: fixture('versiondb.json') },
		search: () => ({ json: eggs }),
		detail: (dbid) => record(dbid),
		dbid: (foodId) => {
			const found = eggs.find((e) => e.foodid === foodId);
			return found ? { json: found.id } : { status: 404 };
		},
		...over
	};
	t.mock(host, (call) => {
		const url = new URL(call.path, `https://${host}`);
		const path = url.pathname.split('/BLV-api')[1];
		if (path === '/versiondb') return api.version;
		if (path === '/foods') return api.search(url.searchParams);
		const [, kind, id] = path.split('/');
		if (kind === 'food') return api.detail(Number(id), url.searchParams.get('lang')!);
		return api.dbid(Number(id));
	});
	return api;
};

const cache = async (t: Scenario) => {
	for (const text of [
		'SELECT food_id, lang, dbid, name, category, generic, nutrients::text, db_version FROM swiss_foods ORDER BY 1, 2',
		'SELECT query, lang, results::text, db_version FROM swiss_food_searches ORDER BY 1, 2'
	]) {
		const { ts, go } = await t.sql(text);
		t.same(text, ts, go);
	}
};

const search = (t: Scenario, user: User, query: Record<string, string>, status?: number) =>
	t.req(user, 'GET', '/api/swiss-foods/search', { query, status });
const get = (
	t: Scenario,
	user: User,
	id: number | string,
	status?: number,
	query?: Record<string, string>
) => t.req(user, 'GET', `/api/swiss-foods/${id}`, { status, query });

scenario(
	'swiss foods: search, records and one food',
	async (t) => {
		const user = await t.user({ empty: true });
		const german = await t.user({ empty: true });
		await t.sql(`UPDATE users SET locale = 'de' WHERE id = $1`, [german.id]);
		const api = fake(t);

		await search(t, user, { q: 'Ei', lang: 'de' });
		await search(t, user, { q: ' EI ', lang: 'de', limit: '2' });
		await search(t, german, { q: 'ei' });
		// The other language: the list again, the records copied from the German ones.
		api.search = () => ({
			json: eggs.map((e) => ({ ...e, foodName: `Egg ${e.foodid}`, categoryNames: ' Eggs ' }))
		});
		await search(t, user, { q: 'ei' });
		api.search = () => ({ json: [] });
		await search(t, user, { q: 'nothing' });
		await search(t, user, { q: 'nothing' });
		await search(t, user, { q: 'e' });
		await search(t, user, { q: '%_ e _%' });
		await search(t, user, { q: '' });
		await get(t, user, 290);
		await get(t, german, 290);
		await get(t, user, 290, 200, { lang: 'de' });
		await get(t, user, 410, 200, { lang: 'en' });

		api.dbid = (foodId) => (foodId === 62 ? { json: [milk.id, 1] } : { status: 404 });
		api.detail = (dbid) => (dbid === milk.id ? { json: milk } : { status: 404 });
		await get(t, user, 62, 200, { lang: 'en' });
		await get(t, user, 62, 200, { lang: 'en' });
		await get(t, user, 999, 404);
		await cache(t);

		for (const bad of ['abc', '1234567890', '-1', '1.5']) await get(t, user, bad, 400);
		await get(t, user, 290, 400, { lang: 'fr' });
		for (const query of [
			{},
			{ q: 'ei', lang: 'fr' },
			{ q: 'ei', limit: '0' },
			{ q: 'ei', limit: '21' },
			{ q: 'ei', limit: '1.5' },
			{ q: 'x'.repeat(201) }
		] as Record<string, string>[])
			await search(t, user, query, 400);
		await t.req(null, 'GET', '/api/swiss-foods/search', { query: { q: 'ei' }, status: 401 });
		await t.req(null, 'GET', '/api/swiss-foods/290', { status: 401 });
	},
	{ serial: true, profile: { name: 'swiss', env: {} }, refusals: true }
);

scenario(
	'swiss foods: records that are missing, incomplete or late',
	async (t) => {
		const user = await t.user({ empty: true });
		const list = [
			row(1001, 9001, 'Apfel, roh'),
			row(1002, 9002, 'Apfelsaft'),
			row(1003, 9003, 'Apfelmus', { generic: false, categoryNames: null }),
			row(1004, 9004, 'Bratapfel', { generic: null }),
			row(0, 0, '   '),
			{ id: 'x' },
			null
		];
		const api = fake(t, {
			search: () => ({ json: list }),
			detail: (dbid) => {
				const names = { id: dbid, foodid: dbid + 8000, name: `Apfel ${dbid}` };
				if (dbid === 1001) return { status: 404 };
				if (dbid === 1002) return { json: { ...egg, ...names, values: [] } };
				if (dbid === 1004) return { ...record(dbid, names), delayMs: 7600 };
				return record(dbid, { ...names, isgeneric: false, categories: [{ name: 1 }] });
			}
		});
		await search(t, user, { q: 'apfel', lang: 'de' });
		await Bun.sleep(900);
		await search(t, user, { q: 'apfel', lang: 'de' });
		api.dbid = () => ({ json: 1002 });
		await get(t, user, 9002, 404, { lang: 'de' });
		api.dbid = () => ({ json: 1001 });
		await get(t, user, 9001, 404, { lang: 'de' });
		await cache(t);
	},
	{ serial: true, profile: { name: 'swiss-records', env: {} }, refusals: true }
);

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const seed = async (t: Scenario) => {
	const [old, recent] = [ago(40), ago(1)];
	const nutrients = JSON.stringify({ calories: 140, protein: 12, carbs: 1, fat: 10, fiber: 0 });
	const foods = [
		[7001, 'de', 'Altes Ei', 'V 6.0', old],
		[7002, 'de', 'Frisches Ei', 'V 7.1', recent],
		[7003, 'en', 'Old egg', 'V 6.0', old]
	];
	for (const [id, lang, name, version, age] of foods) {
		await t.sql(
			`INSERT INTO swiss_foods (food_id, lang, dbid, name, generic, nutrients, db_version, fetched_at)
			 VALUES ($1, $2, $1, $3, true, $4::jsonb, $5, $6)
			 ON CONFLICT DO NOTHING`,
			[id, lang, name, nutrients, version, age]
		);
	}
	const hits = JSON.stringify([
		{ foodId: 7001, dbid: 7001, name: 'Altes Ei', category: null, generic: true },
		{ foodId: 7002, dbid: 7002, name: 'Frisches Ei', category: 'Eier', generic: true }
	]);
	await t.sql(
		`INSERT INTO swiss_food_searches (query, lang, results, db_version, fetched_at)
		 VALUES ('altes', 'de', $1::jsonb, 'V 6.0', $2) ON CONFLICT DO NOTHING`,
		[hits, old]
	);
};

scenario(
	'swiss foods: an outage serves what the cache has',
	async (t) => {
		const user = await t.user({ empty: true });
		await seed(t);
		fake(t, { search: () => ({ status: 503, headers: { 'retry-after': '120' } }) });
		await search(t, user, { q: 'altes', lang: 'de' });
		await search(t, user, { q: 'unknown', lang: 'de' });
		await get(t, user, 7001, 200, { lang: 'de' });
		await get(t, user, 7001, 200, { lang: 'en' });
		await get(t, user, 7003, 200, { lang: 'de' });
		await get(t, user, 7004, 503, { lang: 'de' });
		await search(t, user, { q: 'altes', lang: 'de' });
		await cache(t);
	},
	{ serial: true, profile: { name: 'swiss-outage', env: {} }, refusals: true }
);

scenario(
	'swiss foods: switched off',
	async (t) => {
		const user = await t.user({ empty: true });
		await seed(t);
		fake(t);
		await search(t, user, { q: 'altes', lang: 'de' });
		await search(t, user, { q: 'unknown', lang: 'de' });
		await get(t, user, 7002, 200, { lang: 'de' });
		await get(t, user, 7004, 503, { lang: 'de' });
		t.upstreamCalls();
	},
	{
		serial: true,
		profile: { name: 'swiss-off', env: { SWISS_FOOD_DATABASE_ENABLED: 'FALSE' } },
		refusals: true
	}
);

scenario(
	'swiss foods: lookups a user may cause',
	async (t) => {
		const user = await t.user({ empty: true });
		const block = (query: string) => Number(query.split(' ')[1]) * 100;
		fake(t, {
			search: (query) => ({
				json: Array.from({ length: 25 }, (_, i) => {
					const id = 2000 + block(query.get('search')!) + i;
					return row(id, id + 6000, `Kakao ${i}`);
				})
			}),
			detail: (dbid) => record(dbid, { id: dbid, foodid: dbid + 6000, name: `Kakao ${dbid % 100}` })
		});
		for (let i = 0; i < 16; i++)
			await search(t, user, { q: `kakao ${i}`, limit: '20', lang: 'de' });
		await get(t, user, 1, 429);
		// The routes' own limits, 30 a minute each.
		for (let i = 16; i < 31; i++)
			await search(t, user, { q: 'kakao 0', limit: '1', lang: 'de' }, i < 30 ? 200 : 429);
		for (let i = 1; i < 31; i++) await get(t, user, 'abc', i < 30 ? 400 : 429);
	},
	{ serial: true, profile: { name: 'swiss-limit', env: {} }, refusals: true }
);

scenario(
	'swiss foods: a search later than its budget',
	async (t) => {
		const user = await t.user({ empty: true });
		const api = fake(t, { search: () => ({ json: eggs, delayMs: 7600 }) });
		await search(t, user, { q: 'spaet', lang: 'de' });
		await Bun.sleep(900);
		api.search = () => ({ status: 500 });
		await search(t, user, { q: 'spaet', lang: 'de' });
		await cache(t);
	},
	{ serial: true, profile: { name: 'swiss-late', env: {} } }
);
