import { scenario, type Scenario, type User } from '../lib/scenario';

/** Datasets are shared tables, so every id and name carries the scenario's salt. */
const datasets = async (t: Scenario, user: User) => {
	const set = async (name: string, priority: number, access: boolean) => {
		const id = t.id(`set-${name}`);
		await t.sql(
			`INSERT INTO catalog_datasets (id, key, name, source, priority) VALUES ($1, $2, $2, 'migros', $3)`,
			[id, `${t.salt}-${name}`, priority]
		);
		if (access) {
			await t.sql(`INSERT INTO catalog_access (user_id, dataset_id) VALUES ($1, $2)`, [
				user.id,
				id
			]);
		}
		return id;
	};
	return {
		first: await set('first', 1, true),
		second: await set('second', 5, true),
		hidden: await set('hidden', 0, false)
	};
};

const insert = async (t: Scenario, dataset: string, key: string, values: object) => {
	const id = t.id(`food-${key}`);
	const row: Record<string, unknown> = {
		id,
		dataset_id: dataset,
		name: key,
		serving_size: 100,
		serving_unit: 'g',
		calories: 100.5555,
		protein: 1.005,
		carbs: 10,
		fat: 2,
		fiber: 0,
		created_at: '2026-01-05T10:00:00.123Z',
		...values
	};
	const columns = Object.keys(row);
	await t.sql(
		`INSERT INTO catalog_foods (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`)})`,
		Object.values(row)
	);
	return id;
};

const off = 'https://images.openfoodfacts.org/images/a.jpg';

scenario(
	'catalog: search, barcode and saving a copy',
	async (t) => {
		const user = await t.user({ empty: true });
		const outsider = await t.user({ empty: true });
		const sets = await datasets(t, user);
		const word = `Kat${t.salt.slice(0, 6)}`;
		const full = await insert(t, sets.second, `${word} Zopf`, {
			brand: 'Jowa',
			language: 'de',
			saturated_fat: 3.14159,
			sodium: 0,
			vitamin_d: 0.0000001,
			barcode: '7610095131003',
			nutri_score: 'b',
			nova_group: 3,
			additives: '{en:e1,en:e2}',
			ingredients_text: 'Mehl, "Butter"',
			image_url: off,
			source_url: 'https://migros.ch/x',
			source_ref: '123',
			crawled_at: '2026-01-02T03:04:05Z'
		});
		const other = await insert(t, sets.first, `${word} Ärger 100% _x_ \\`, {
			barcode: '7610095131003',
			image_url: 'https://image.migros.ch/a.jpg'
		});
		await insert(t, sets.first, `${word} apfel`, { image_url: '/uploads/abc.webp' });
		await insert(t, sets.first, `${word} Apfel`, {
			image_url: 'http://images.openfoodfacts.org/a'
		});
		await insert(t, sets.second, `${word} birne`, {
			image_url: 'HTTPS://IMAGES.OPENFOODFACTS.NET/b'
		});
		await insert(t, sets.second, `${word} kirsche`, { image_url: 'not a url' });
		await insert(t, sets.second, `${word} leer`, { image_url: '' });
		const hidden = await insert(t, sets.hidden, `${word} geheim`, { barcode: '7610095131010' });

		const search = (q: string, o: { limit?: string; status?: number } = {}, who = user) =>
			t.req(who, 'GET', '/api/catalog/search', {
				query: { q, limit: o.limit },
				status: o.status
			});
		await search(word);
		await search(`  ${word.toLowerCase()}  `);
		await search(`${word} %`);
		await search('100% _x_ \\');
		await search(`${word} _pfel`);
		for (const limit of ['1', '0', '', '-3', '2', '999', 'abc', 'Infinity', '0x3']) {
			await search(word, { limit });
		}
		await search(word, { limit: '1.5', status: 500 });
		await search('a');
		await search(' a ');
		await search('');
		await t.req(user, 'GET', '/api/catalog/search');
		await search(word, {}, outsider);

		const barcode = (code: string, status?: number, who = user) =>
			t.req(who, 'GET', `/api/catalog/barcode/${code}`, { status });
		await barcode('7610095131003');
		await barcode('7610095131010', 404);
		await barcode('7610095131003', 404, outsider);
		await barcode('00000000', 404);
		await barcode('123', 400);
		await barcode('abcdefgh', 400);
		await barcode('%207610095131003%20', 404);

		const save = (id: string, status: number, who: User | null = user) =>
			t.req(who, 'POST', `/api/catalog/${id}/save`, { status });
		await save(full, 201);
		// The same barcode again.
		await save(full, 409);
		await save(other, 409);
		await save(hidden, 404);
		await save(full, 404, outsider);
		await save(t.id('nothing'), 404);
		await save('abc', 400);
		await t.req(user, 'GET', '/api/foods');

		// Rows the food schema refuses.
		const long = await insert(t, sets.first, 'x'.repeat(201), {});
		await save(long, 500);
		const brand = await insert(t, sets.first, 'brand', { brand: 'y'.repeat(201) });
		await save(brand, 500);
		const unit = await insert(t, sets.first, 'picture', { image_url: off });
		await save(unit, 201);
		const none = await insert(t, sets.first, 'nothing else', {
			image_url: 'https://image.migros.ch/a.jpg',
			additives: '{}'
		});
		await save(none, 201);

		await t.req(null, 'GET', '/api/catalog/search', { query: { q: 'apfel' }, status: 401 });
		await t.req(null, 'GET', '/api/catalog/barcode/1', { status: 401 });
		await save(full, 401, null);
	},
	{ refusals: true }
);
