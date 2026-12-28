import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import sharp from 'sharp';
import { sameArchives } from '../lib/archive';
import { scenario, type Answer, type Scenario, type Side, type User } from '../lib/scenario';

type Row = Record<string, unknown>;

const secondsLeft: [RegExp, string][] = [[/^(3[56]\d\d|[1-5]\d|60)$/, '<seconds>']];

const fixture = (name: string) =>
	new Uint8Array(readFileSync(join(import.meta.dir, '../../../tests/fixtures/food-package', name)));

const picture = unzipSync(fixture('server-export.bissbilanz'))['images/f1.webp'];
const photo = new Uint8Array(
	await sharp(randomBytes(600 * 400 * 3), { raw: { width: 600, height: 400, channels: 3 } })
		.jpeg()
		.toBuffer()
);

const zipped = (files: Zippable) => zipSync(files, { level: 6, mtime: Date.UTC(2026, 0, 1) });

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const upload =
	(bytes: Uint8Array, extra: Record<string, string | Uint8Array> = {}) =>
	() => {
		const data = new FormData();
		data.set('file', new File([bytes as BlobPart], 'foods.bissbilanz'));
		for (const [key, value] of Object.entries(extra)) {
			if (typeof value === 'string') data.set(key, value);
			else data.set(key, new File([value as BlobPart], `${key}.json`));
		}
		return data;
	};

// Images are rendered at once, and a failure is noted when its rendering ends.
const anyIssueOrder = (t: Scenario) => (ts: Answer, go: Answer) => {
	const sorted = ({ issues = [], ...rest }: Row & { issues?: Row[] }) => {
		const all = issues.map((issue) => JSON.stringify(issue));
		const ofImages = (issue: string) => /: image (missing from|could not)/.test(issue);
		return {
			...rest,
			issues: [...all.filter((issue) => !ofImages(issue)), ...all.filter(ofImages).sort()]
		};
	};
	t.same('status', ts.status, go.status);
	t.same('result', sorted(ts.json), sorted(go.json));
	return [];
};

const preview = (t: Scenario, user: User | null, bytes: Uint8Array, status?: number) =>
	t.req(user, 'POST', '/api/foods/package/preview', { raw: upload(bytes), status });

const commit = (
	t: Scenario,
	user: User,
	bytes: Uint8Array,
	choices: Row | string,
	o: { status?: number; note?: string; compare?: ReturnType<typeof anyIssueOrder> } = {}
) =>
	t.req(user, 'POST', '/api/foods/package/import', {
		raw: upload(bytes, {
			resolutions:
				typeof choices === 'string'
					? choices
					: JSON.stringify({ packageHash: sha(bytes), ...choices })
		}),
		...o
	});

const food = (ref: string, name: string, more: Row = {}) => ({
	ref,
	name,
	servingSize: 100,
	servingUnit: 'g',
	calories: 250.55,
	protein: 10.05,
	carbs: 20,
	fat: 5,
	fiber: 1,
	...more
});

const recipe = (ref: string, name: string, ingredients: [string, string?][], more: Row = {}) => ({
	ref,
	name,
	totalServings: 4,
	// No two rows alike, or nothing but their random ids would tell the recipes apart.
	ingredients: ingredients.map(([food, servingUnit = 'g'], index) => ({
		food,
		quantity: 120.5 + Number(ref.slice(1)) + index / 8,
		servingUnit
	})),
	...more
});

const manifest = (foods: Row[], recipes: Row[] = [], more: Row = {}) => ({
	format: 'bissbilanz.food-package',
	formatVersion: 1,
	exportedAt: '2026-03-01T10:00:00.000Z',
	foods,
	recipes,
	...more
});

const pack = (content: unknown, images: Record<string, Uint8Array> = {}, folder = '') =>
	zipped({
		[`${folder}README.txt`]: strToU8('hello'),
		[`${folder}bissbilanz-foods.json`]: strToU8(
			typeof content === 'string' ? content : JSON.stringify(content)
		),
		...Object.fromEntries(
			Object.entries(images).map(([name, bytes]) => [folder + name, bytes] as const)
		)
	});

scenario('the packages the apps ship', async (t) => {
	for (const name of ['android-export.bissbilanz', 'server-export.bissbilanz']) {
		const bytes = fixture(name);
		const user = await t.user({ empty: true });
		await preview(t, user, bytes);
		await commit(t, user, bytes, {});
		const again = await preview(t, user, bytes);
		const conflicts = (side: Side, choose: string) => {
			const found = (side === 'ts' ? again.ts : again.go).json.conflicts;
			return JSON.stringify({
				packageHash: sha(bytes),
				foods: found.foods.map((c: Row) => ({
					ref: c.ref,
					existingId: (c.existing as Row).id,
					action: choose
				})),
				recipes: found.recipes.map((c: Row) => ({
					ref: c.ref,
					existingId: (c.existing as Row).id,
					action: choose
				}))
			});
		};
		for (const choose of ['skip', 'replace', 'keep_both']) {
			await t.req(user, 'POST', '/api/foods/package/import', {
				raw: (side) => upload(bytes, { resolutions: conflicts(side, choose) })(),
				note: choose
			});
		}
		await preview(t, user, bytes);
		await t.compareRows();
	}
});

/** The importer's foods the packages of the conflict scenarios run into. */
const seed = async (t: Scenario, user: User) => {
	const add = (id: string, name: string, more: Row = {}) => {
		const row: Row = {
			id: t.id(id),
			user_id: user.id,
			name,
			serving_size: 100,
			serving_unit: 'g',
			calories: 100.55,
			protein: 1,
			carbs: 2,
			fat: 3,
			fiber: 4,
			updated_at: '2026-01-01T10:00:00Z',
			...more
		};
		const keys = Object.keys(row);
		return t.sql(
			`INSERT INTO foods (${keys}) VALUES (${keys.map((_, i) => `$${i + 1}`)})`,
			Object.values(row)
		);
	};
	await add('apple', 'Äpfel   Gala', { brand: 'Hof', image_url: `/uploads/${t.id('old')}.webp` });
	await add('apple2', 'apfel gala', { brand: 'hof', updated_at: '2025-01-01T10:00:00Z' });
	await add('oat', 'Oats', { barcode: '111' });
	await add('oatName', 'Porridge oats', { updated_at: null });
	await add('milk', 'Milk', { serving_unit: 'ml', barcode: '222' });
	await add('juice', 'Juice', { serving_unit: 'ml' });
	await add('pill', 'Zinc', { kind: 'supplement', barcode: '333' });
	await add('flour', 'Flour', { is_favorite: true, rating: 4, rating_note: 'fine' });
	await add('sugar', 'Sugar');
	const own = (id: string, name: string, updated = '2026-01-01') =>
		t.sql(
			`INSERT INTO recipes (id, user_id, name, total_servings, updated_at, image_url)
			 VALUES ($1, $2, $3, 2, $5, $4)`,
			[
				t.id(id),
				user.id,
				name,
				id === 'bread' ? `/uploads/${t.id('oldbread')}.webp` : null,
				updated
			]
		);
	await own('bread', 'Bread');
	await own('bread2', 'BREAD ', '2025-01-01');
	await own('cake', 'Cake');
	const uses = (recipeId: string, foodId: string, unit: string, order: number) =>
		t.sql(
			`INSERT INTO recipe_ingredients (recipe_id, food_id, quantity, serving_unit, sort_order)
			 VALUES ($1, $2, 10, $3, $4)`,
			[t.id(recipeId), t.id(foodId), unit, order]
		);
	await uses('bread', 'milk', 'ml', 1);
	await uses('bread', 'flour', 'g', 0);
	await uses('cake', 'sugar', 'g', 0);
	await t.sql(
		`INSERT INTO recipe_steps (recipe_id, sort_order, text, image_url) VALUES
		 ($1, 0, 'knead', $2), ($1, 1, 'bake', null), ($3, 0, 'mix', null)`,
		[t.id('bread'), `/uploads/${t.id('oldstep')}.webp`, t.id('cake')]
	);
	await t.sql(
		`INSERT INTO food_entries (user_id, food_id, date, meal_type, servings) VALUES
		 ($1, $2, '2026-03-01', 'Lunch', 1), ($1, $2, '2026-03-02', 'Lunch', 1)`,
		[user.id, t.id('flour')]
	);
	await t.sql(
		`INSERT INTO food_entries (user_id, recipe_id, date, meal_type, servings)
		 VALUES ($1, $2, '2026-03-01', 'Lunch', 1)`,
		[user.id, t.id('cake')]
	);
	const labels = Array.from({ length: 19 }, (_, i) => `label${i}`);
	for (const label of labels) {
		await t.sql(
			`INSERT INTO food_labels (food_id, user_id, label, source) VALUES ($1, $2, $3, 'user')`,
			[t.id('flour'), user.id, label]
		);
	}
	for (const dir of Object.values(t.uploads)) {
		mkdirSync(dir, { recursive: true });
		for (const name of ['old', 'oldbread', 'oldstep']) {
			writeFileSync(join(dir, `${t.id(name)}.webp`), picture);
		}
	}
	for (const name of ['old', 'oldbread', 'oldstep']) {
		await t.sql(`INSERT INTO uploads (filename, user_id, size_bytes) VALUES ($1, $2, $3)`, [
			`${t.id(name)}.webp`,
			user.id,
			picture.length
		]);
	}
};

const content = manifest(
	[
		food('f1', 'Apfel Gala', {
			brand: ' HOF ',
			image: 'images/a.webp',
			labels: ['Fruit', 'fruit', 'apples', '  '],
			imageUrl: 'https://images.openfoodfacts.org/a.jpg'
		}),
		food('f2', 'Porridge oats', { barcode: ' 111 ', servingSize: 40, image: 'images/gone.webp' }),
		food('f3', 'Milk', { barcode: '222', image: 'images/broken.png' }),
		food('f4', 'Flour', { labels: ['wheat', 'flour', 'powder'], image: 'images/big.jpg' }),
		food('f5', 'Zinc', { barcode: '333', sodium: 0, vitaminC: 1.25, novaGroup: 3 }),
		food('f6', 'New one', {
			barcode: '333',
			brand: '  ',
			additives: ['en:e100'],
			nutriScore: 'b',
			ingredientsText: 'x',
			imageUrl: 'http://images.openfoodfacts.org/a.jpg'
		}),
		food('f7', 'New two', { barcode: '444', image: 'images/a.webp' }),
		food('f8', 'New three', {
			barcode: '444',
			imageUrl: 'https://images.openfoodfacts.net/b.jpg'
		}),
		food('f9', 'Juice', { role: 'ingredient' }),
		food('f10', 'Only an ingredient', { role: 'ingredient', imageUrl: '/uploads/x.webp' }),
		food('f11', 'Unused ingredient', { role: 'ingredient' }),
		food('f12', 'Flour', { imageUrl: 'not a url', calories: 12 }),
		food('f13', 'Sugar'),
		food('f14', 'Water', { servingUnit: 'ml' })
	],
	[
		recipe('r1', 'bread', [['f4'], ['f3'], ['f1'], ['f3']], {
			image: 'images/b.webp',
			cookedWeight: 800,
			steps: [
				{ text: ' knead ', image: 'images/a.webp' },
				{ text: 'wait', image: 'images/gone.webp', imageUrl: 'https://example.com/x.jpg' },
				{ text: 'bake', imageUrl: 'https://images.openfoodfacts.org/s.jpg' }
			]
		}),
		recipe('r2', 'Cake', [['f13'], ['f10'], ['f9']]),
		recipe('r3', 'Cake', [['f13']], { steps: [], image: 'images/broken.png', totalServings: 5 }),
		recipe('r4', 'Fresh', [['f10'], ['f9'], ['f7']], {
			steps: [{ text: 'a', image: 'images/big.jpg' }]
		}),
		recipe('r5', 'Empty', []),
		recipe('r6', 'Missing', [['f99']]),
		recipe('r7', 'Wrong unit', [['f14', 'g']])
	]
);

const images = {
	'images/a.webp': picture,
	'images/b.webp': photo,
	'images/big.jpg': photo,
	'images/broken.png': randomBytes(100)
};

type Choice = { ref: string; action: string; existingId: string };

const choices = (t: Scenario, foods: string, recipes: string, more: Row = {}) => {
	const targets: Record<string, string> = {
		f1: 'apple',
		f2: 'oat',
		f3: 'milk',
		f4: 'flour',
		f9: 'juice',
		f12: 'flour',
		f13: 'sugar'
	};
	const of = (ref: string, existing: string, action: string): Choice => ({
		ref,
		action,
		existingId: t.id(existing)
	});
	return {
		foods: Object.entries(targets).map(([ref, id]) => of(ref, id, foods)),
		recipes: [of('r1', 'bread', recipes), of('r2', 'cake', recipes), of('r3', 'cake', recipes)],
		...more
	};
};

scenario('conflicts and the preview of them', async (t) => {
	const user = await t.user({ empty: true });
	await seed(t, user);
	const bytes = pack(content, images);
	await preview(t, user, bytes);
	await preview(t, user, pack(content, images, 'My foods/'));
});

for (const [foodAction, recipeAction] of [
	['skip', 'keep_both'],
	['replace', 'replace'],
	['keep_both', 'skip']
]) {
	scenario(`import with foods to ${foodAction}, recipes to ${recipeAction}`, async (t) => {
		const user = await t.user({ empty: true });
		await seed(t, user);
		const bytes = pack(content, images);
		const chosen = choices(t, foodAction, recipeAction);
		if (foodAction === 'replace') chosen.foods.find((c) => c.ref === 'f3')!.action = 'skip';
		await commit(t, user, bytes, chosen, { compare: anyIssueOrder(t) });
		await t.compareRows();
		// Foods or recipes kept twice tie for the newest, which their random ids decide.
		if (foodAction === 'replace') {
			const left = (side: Side) =>
				['old', 'oldbread', 'oldstep'].filter((name) =>
					existsSync(join(t.uploads[side], `${t.id(name)}.webp`))
				);
			t.same('images the replaced items left behind', left('ts'), left('go'));
			await preview(t, user, bytes);
		}
	});
}

scenario('mappings onto own foods', async (t) => {
	const user = await t.user({ empty: true });
	await seed(t, user);
	const bytes = pack(content, images);
	const base = choices(t, 'skip', 'keep_both');
	const map = (ref: string, food: string) => ({ ref, foodId: t.id(food) });
	const refused: [string, Row][] = [
		['not in the package', { mappings: [map('f99', 'sugar')] }],
		['a conflict', { mappings: [map('f1', 'sugar')] }],
		['twice', { mappings: [map('f6', 'sugar'), map('f6', 'sugar')] }],
		['a supplement', { mappings: [map('f6', 'pill')] }],
		['nobody’s food', { mappings: [map('f6', 'nothing')] }],
		['a unit that does not fit', { mappings: [map('f10', 'juice')] }]
	];
	for (const [note, more] of refused) {
		await commit(t, user, bytes, { ...base, ...more }, { status: 400, note });
	}
	await commit(
		t,
		user,
		bytes,
		{ ...base, mappings: [map('f10', 'sugar'), map('f7', 'flour'), map('f6', 'oat')] },
		{ compare: anyIssueOrder(t) }
	);
	await t.compareRows();
});

scenario(
	'choices that do not fit',
	async (t) => {
		const user = await t.user({ empty: true });
		await seed(t, user);
		const bytes = pack(content, images);
		const base = choices(t, 'skip', 'skip');
		const bad: [string, Row | string][] = [
			['no choices', {}],
			['a food left out', { ...base, foods: base.foods.slice(1) }],
			['a recipe left out', { ...base, recipes: [] }],
			[
				'another target',
				{ ...base, foods: base.foods.map((c) => ({ ...c, existingId: t.id('x') })) }
			],
			[
				'a choice for a new food',
				{ ...base, foods: [...base.foods, { ...base.foods[0], ref: 'f6' }] }
			],
			[
				'a choice for a new recipe',
				{ ...base, recipes: [...base.recipes, { ...base.recipes[0], ref: 'r4' }] }
			],
			['replace across units', choices(t, 'replace', 'skip')],
			['another package', { ...base, packageHash: 'a'.repeat(64) }],
			['not json', '{'],
			['a byte order mark', '\ufeff{}'],
			['empty', ''],
			['not an object', '[]'],
			['a number', '7'],
			['bad fields', { foods: [{ ref: 'f1', action: 'burn', existingId: 'x' }], mappings: 7 }],
			['bad hash', { packageHash: 'ABC' }]
		];
		for (const [note, chosen] of bad) await commit(t, user, bytes, chosen, { note });
		await t.req(user, 'POST', '/api/foods/package/import', { raw: upload(bytes), status: 400 });
		await t.req(user, 'POST', '/api/foods/package/import', {
			raw: upload(bytes, { resolutions: strToU8('\ufeff{"packageHash":"1"}') })
		});
		await t.compareRows();
	},
	{ refusals: true }
);

const archives = (): [string, Uint8Array][] => {
	const one = manifest([food('f1', 'One')]);
	const json = (value: unknown) => strToU8(JSON.stringify(value));
	const damaged = pack(one);
	damaged.fill(7, 40, 60);
	const truncated = pack(one).slice(0, -30);
	return [
		['nothing', new Uint8Array(0)],
		['text', strToU8('hello')],
		['json alone', json(one)],
		['one mark', strToU8(`\ufeff${JSON.stringify(one)}`)],
		['two marks', strToU8(`\ufeff\ufeff${JSON.stringify(one)}`)],
		['three marks', strToU8(`\ufeff\ufeff\ufeff${JSON.stringify(one)}`)],
		['null', strToU8('null')],
		['a number', strToU8('5')],
		['a text', strToU8('"x"')],
		['a list', strToU8('[]')],
		['an empty object', strToU8('{}')],
		['an account export', json({ formatVersion: 1, foods: [] })],
		['another format', json({ ...one, format: 'x' })],
		['a newer version', json({ ...one, formatVersion: 2 })],
		['an older version', json({ ...one, formatVersion: 0 })],
		['a version as text', json({ ...one, formatVersion: '2' })],
		['half a version', json({ ...one, formatVersion: 1.5 })],
		['no foods', json({ format: one.format, formatVersion: 1 })],
		['empty', json(manifest([]))],
		['unknown keys', json({ ...one, more: 1, foods: [food('f1', 'x', { more: 2 })] })],
		[
			'double refs',
			json(
				manifest([food('f1', 'a'), food('f1', 'b')], [recipe('r1', 'x', []), recipe('r1', 'y', [])])
			)
		],
		['a long ref', json(manifest([food('f1234567', 'a')]))],
		['a climbing image', json(manifest([food('f1', 'a', { image: 'images/../x.webp' })]))],
		['an absolute image', json(manifest([food('f1', 'a', { image: '/etc/passwd' })]))],
		['bad food', json(manifest([food('f1', '  ', { servingUnit: 'ell', calories: -1 })]))],
		['bad step', json(manifest([food('f1', 'a')], [recipe('r1', 'x', [['f1']], { steps: [{}] })]))],
		['zip', pack(one)],
		['zip with a folder', pack(one, {}, 'a/')],
		['zip two folders deep', pack(one, {}, 'a/b/')],
		[
			'zip with two manifests',
			zipped({ 'a/bissbilanz-foods.json': json(one), 'bissbilanz-foods.json': strToU8('x') })
		],
		['zip of an account export', zipped({ 'bissbilanz.json': json({}) })],
		[
			'zip of an account export in a folder',
			zipped({ 'x/bissbilanz.json': json({}), 'a.txt': strToU8('') })
		],
		['zip without a manifest', zipped({ 'a.txt': strToU8('a') })],
		['zip of nothing', zipped({})],
		['zip with an empty manifest', zipped({ 'bissbilanz-foods.json': strToU8('') })],
		[
			'zip with a huge manifest',
			zipped({ 'bissbilanz-foods.json': new Uint8Array(41 * 1024 * 1024) })
		],
		[
			'zip with too many files',
			zipped(
				Object.fromEntries(Array.from({ length: 76_100 }, (_, i) => [`${i}`, new Uint8Array(0)]))
			)
		],
		['damaged zip', damaged],
		['truncated zip', truncated],
		['just the signature', new Uint8Array([0x50, 0x4b, 3, 4])],
		['text too long for a manifest', new Uint8Array(41 * 1024 * 1024)]
	];
};

scenario(
	'files that are or are not packages',
	async (t) => {
		let user = await t.user({ empty: true });
		for (const [index, [note, bytes]] of archives().entries()) {
			if (index % 25 === 0) user = await t.user({ empty: true });
			await t.req(user, 'POST', '/api/foods/package/preview', { raw: upload(bytes), note });
		}
	},
	{ refusals: true }
);

scenario('images that are missing, too large or unreadable', async (t) => {
	const user = await t.user({ empty: true });
	const list = [
		food('f1', 'huge', { image: 'images/huge.webp' }),
		food('f2', 'broken', { image: 'images/broken.webp' }),
		food('f3', 'gone', { image: 'images/gone.webp' }),
		food('f4', 'one', { image: 'images/one.webp' }),
		food('f5', 'two', { image: 'images/two.webp' }),
		food('f6', 'three', { image: 'images/three.webp' }),
		food('f7', 'four', { image: 'images/four.webp' }),
		food('f8', 'five', { image: 'images/five.webp' }),
		food('f9', 'gone too', { image: 'images/gone2.webp' }),
		food('f10', 'broken too', { image: 'images/broken.webp' })
	];
	const bytes = pack(manifest(list), {
		'images/huge.webp': new Uint8Array(5 * 1024 * 1024 + 1),
		'images/broken.webp': randomBytes(30),
		...Object.fromEntries(
			['one', 'two', 'three', 'four', 'five'].map((name) => [`images/${name}.webp`, photo])
		)
	});
	await preview(t, user, bytes);
	await commit(t, user, bytes, {}, { compare: anyIssueOrder(t) });
	await t.compareRows();
	await commit(t, await t.user({ empty: true }), pack(manifest([list[2]])), {});
	// The damaged image data fails only when it is inflated.
	const cut = pack(manifest([food('f1', 'x', { image: 'images/a.webp' })]), {
		'images/a.webp': strToU8('a'.repeat(1000))
	});
	const at = Buffer.from(cut).indexOf('images/a.webp') + 13;
	cut.fill(0xff, at, at + 4);
	const other = await t.user({ empty: true });
	await preview(t, other, cut);
	await t.req(other, 'POST', '/api/foods/package/import', {
		raw: upload(cut, { resolutions: JSON.stringify({ packageHash: sha(cut) }) }),
		status: 500
	});
});

scenario('thousands of new foods and conflicts', async (t) => {
	const user = await t.user({ empty: true });
	const list = Array.from({ length: 2100 }, (_, i) =>
		food(`f${i}`, `Food ${i}`, { barcode: `b${i}`, labels: ['x'] })
	);
	const bytes = pack(
		manifest(
			list,
			Array.from({ length: 60 }, (_, i) => recipe(`r${i}`, `Recipe ${i}`, [[`f${i}`]]))
		)
	);
	await preview(t, user, bytes);
	await commit(t, user, bytes, {});
	await preview(t, user, bytes);
});

scenario('the request lacking parts, and the hourly limit', async (t) => {
	const user = await t.user({ empty: true });
	const bytes = pack(manifest([food('f1', 'One')]));
	for (const path of ['preview', 'import']) {
		const url = `/api/foods/package/${path}`;
		await t.req(null, 'POST', url, { raw: upload(bytes), status: 401 });
		await t.req(user, 'POST', url, { body: {}, status: 400 });
		await t.req(user, 'POST', url, { raw: new FormData(), status: 400 });
		const text = new FormData();
		text.set('file', 'not a file');
		await t.req(user, 'POST', url, { raw: text, status: 400 });
	}
	for (let i = 0; i < 24; i++) await preview(t, user, bytes);
	await t.req(user, 'POST', '/api/foods/package/preview', {
		raw: upload(bytes),
		status: 429,
		replace: secondsLeft
	});
	await t.req(user, 'POST', '/api/foods/package/import', {
		raw: upload(bytes),
		status: 429,
		replace: secondsLeft
	});
});

const exportable = async (t: Scenario, user: User) => {
	await seed(t, user);
	const set = (sql: string, ...params: unknown[]) => t.sql(sql, params);
	await set(
		`UPDATE foods SET image_url = 'https://images.openfoodfacts.org/y.jpg', sodium = 0.1, vitamin_c = 2.5,
		 additives = '{en:e1}', nutri_score = 'a', nova_group = 2, ingredients_text = 'Ä "x"' WHERE id = $1`,
		t.id('sugar')
	);
	await set(`UPDATE foods SET image_url = 'https://example.com/y.jpg' WHERE id = $1`, t.id('oat'));
	await set(
		`UPDATE foods SET image_url = '/uploads/${t.id('lost')}.webp' WHERE id = $1`,
		t.id('juice')
	);
	await set(`UPDATE foods SET image_url = '/uploads/..' WHERE id = $1`, t.id('milk'));
	await set(
		`UPDATE recipes SET image_url = $2 WHERE id = $1`,
		t.id('cake'),
		`/uploads/${t.id('old')}.webp`
	);
	await set(
		`UPDATE recipe_steps SET image_url = 'https://images.openfoodfacts.net/z.jpg' WHERE text = 'mix' AND recipe_id = $1`,
		t.id('cake')
	);
	await set(
		`UPDATE recipe_steps SET image_url = $2 WHERE text = 'bake' AND recipe_id = $1`,
		t.id('bread'),
		`/uploads/${t.id('oldbread')}.webp`
	);
};

const selections = (t: Scenario): Row[] => [
	{ all: true },
	{ all: true, includeRecipes: 'none' },
	{ all: true, includeRecipes: 'related' },
	{ foodIds: [t.id('sugar')] },
	{ foodIds: [t.id('sugar')], includeRecipes: 'related' },
	{ foodIds: [t.id('pill'), t.id('nothing')] },
	{ recipeIds: [t.id('cake')] },
	{ recipeIds: [t.id('bread'), t.id('cake')] },
	{ brands: ['  HOF ', 'hof', 'none'] },
	{ labels: ['Label3', 'label4', ' label5 '] },
	{ labels: ['!!!'] },
	{ includeRecipes: 'all' },
	{ all: false, foodIds: [], brands: ['x'], includeRecipes: 'related' }
];

scenario(
	'what an export would hold',
	async (t) => {
		const user = await t.user({ empty: true });
		await exportable(t, user);
		for (const body of selections(t)) {
			await t.req(user, 'POST', '/api/foods/package/summary', { body });
		}
		for (const body of [{}, { all: 'yes' }, { foodIds: ['x'] }, [], null, { brands: [''] }]) {
			await t.req(user, 'POST', '/api/foods/package/summary', { body });
			await t.req(user, 'POST', '/api/foods/package/export', { body });
		}
		await t.req(user, 'POST', '/api/foods/package/summary', { raw: '{' });
		await t.req(user, 'POST', '/api/foods/package/export', { raw: '{' });
		await t.req(null, 'POST', '/api/foods/package/summary', { body: { all: true } });
		await t.req(null, 'POST', '/api/foods/package/export', { body: { all: true } });
	},
	{ refusals: true }
);

scenario('exports, and their import elsewhere', async (t) => {
	const user = await t.user({ empty: true });
	await exportable(t, user);
	for (const [index, body] of selections(t).entries()) {
		let sent: Uint8Array | undefined;
		const empty = [5, 10, 12].includes(index);
		await t.req(user, 'POST', '/api/foods/package/export', {
			body,
			status: empty ? 400 : 200,
			compare: (ts, go) => {
				if (ts.status === 200) sent = ts.bytes;
				return sameArchives(t, { anyImageOrder: true })(ts, go);
			}
		});
		if (sent && index < 2) {
			const reader = await t.user({ empty: true });
			await preview(t, reader, sent);
			await commit(t, reader, sent, {});
			await t.compareRows();
		}
	}
});

scenario('names of the download, and the hourly limit', async (t) => {
	const user = await t.user({ empty: true });
	const names = [
		'Lasagne',
		'Grüße & Co. (Nr. 1)!',
		'  ..hidden.. ',
		'con',
		'LPT9',
		'a/b\\c<d>e:f"g|h?i*j\'k`l´m‘n’o“p”q„r',
		'tab\there\u0000\u200b\u2028x',
		'日本語 🥣',
		'x'.repeat(79) + '🥣🥣',
		"a*'()b",
		'___',
		'. .',
		'Åse łódź ŒUF'
	];
	for (const [index, name] of names.entries()) {
		const id = t.id(`n${index}`);
		await t.sql(
			`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber)
			 VALUES ($1, $2, $3, 100, 'g', 1, 1, 1, 1, 1)`,
			[id, user.id, name.replaceAll('\u0000', '\u0001')]
		);
		await t.req(user, 'POST', '/api/foods/package/export', {
			body: { foodIds: [id] },
			compare: sameArchives(t)
		});
	}
	for (let i = names.length; i < 20; i++) {
		await t.req(user, 'POST', '/api/foods/package/export', {
			body: { all: true },
			compare: sameArchives(t)
		});
	}
	await t.req(user, 'POST', '/api/foods/package/export', {
		body: { all: true },
		status: 429,
		replace: secondsLeft
	});
});

const row = (name: string, more: Row = {}) => ({
	name,
	servingSize: 100,
	servingUnit: 'g',
	calories: 100.555,
	protein: 1,
	carbs: 2,
	fat: 3,
	fiber: 4,
	...more
});

scenario('foods imported as rows', async (t) => {
	const user = await t.user({ empty: true });
	await seed(t, user);
	const foods = [
		row('oats', { barcode: 'x' }),
		row('Oats', { brand: 'other' }),
		row('Oats', { servingSize: 40 }),
		row('Zinc', { labels: ['a'] }),
		row('Taken', { barcode: ' 111 ' }),
		row('Pill code', { barcode: '333' }),
		row('Fresh', { barcode: ' 999 ', brand: '', sodium: 1.555, isFavorite: true, rating: 5 }),
		row('Again', { barcode: '999' }),
		row('fresh ', { brand: ' ' })
	];
	await t.req(user, 'POST', '/api/foods/import', { body: { foods }, status: 201 });
	await t.req(user, 'POST', '/api/foods/import', { body: { foods }, status: 201 });
	await t.req(user, 'POST', '/api/foods/import', {
		body: { foods: [row('same', { barcode: 'z ' }), row('same2', { barcode: 'z ' })] },
		status: 201
	});
	await t.req(user, 'POST', '/api/foods/import', { body: { foods: [row('Oats')] }, status: 201 });
	for (const body of [{}, { foods: [] }, { foods: [{}] }, { foods: 1 }]) {
		await t.req(user, 'POST', '/api/foods/import', { body, status: 400 });
	}
	await t.req(user, 'POST', '/api/foods/import', { raw: '{', status: 400 });
	await t.req(null, 'POST', '/api/foods/import', { body: {}, status: 401 });
	await t.compareRows();
});

scenario('uploads beyond the limit', async (t) => {
	const user = await t.user({ empty: true });
	for (const size of [200 * 1024 * 1024 + 100 * 1024, 200 * 1024 * 1024 + 1]) {
		const bytes = new Uint8Array(size);
		await t.req(user, 'POST', '/api/foods/package/preview', { raw: upload(bytes), status: 400 });
	}
});

scenario('more images than fit in memory at once', async (t) => {
	const user = await t.user({ empty: true });
	const blank = new Uint8Array(5 * 1024 * 1024);
	const names = Array.from({ length: 62 }, (_, i) => `images/n${i}.webp`);
	const bytes = pack(
		manifest(names.map((image, i) => food(`f${i}`, `Food ${i}`, { image }))),
		Object.fromEntries(names.map((name) => [name, blank]))
	);
	await preview(t, user, bytes);
	await commit(t, user, bytes, {}, { compare: anyIssueOrder(t) });
});

scenario('exports beyond the size limit', async (t) => {
	const user = await t.user({ empty: true });
	const image = randomBytes(5 * 1024 * 1024);
	for (let i = 0; i < 11; i++) {
		const name = `${t.id(`big${i}`)}.webp`;
		for (const dir of Object.values(t.uploads)) {
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, name), image);
		}
		await t.sql(
			`INSERT INTO foods (user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, image_url)
			 VALUES ($1, $2, 100, 'g', 1, 1, 1, 1, 1, $3)`,
			[user.id, `Big ${i}`, `/uploads/${name}`]
		);
	}
	await t.req(user, 'POST', '/api/foods/package/summary', { body: { all: true } });
	await t.req(user, 'POST', '/api/foods/package/export', { body: { all: true }, status: 413 });
});

scenario('more than a package can hold', async (t) => {
	const user = await t.user({ empty: true });
	await t.sql(
		`INSERT INTO foods (user_id, name, brand, serving_size, serving_unit, calories, protein, carbs, fat, fiber)
		 SELECT $1, 'Food ' || n, CASE WHEN n = 0 THEN 'other' ELSE 'many' END, 100, 'g', 1, 1, 1, 1, 1
		 FROM generate_series(0, 25000) n`,
		[user.id]
	);
	await t.sql(
		`INSERT INTO recipes (id, user_id, name, total_servings) VALUES ($1, $2, 'Other', 1)`,
		[t.id('other'), user.id]
	);
	await t.sql(
		`INSERT INTO recipe_ingredients (recipe_id, food_id, quantity, serving_unit, sort_order)
		 SELECT $1, id, 1, 'g', 0 FROM foods WHERE user_id = $2 AND brand = 'other'`,
		[t.id('other'), user.id]
	);
	const summary = (body: Row, status?: number) =>
		t.req(user, 'POST', '/api/foods/package/summary', { body, status });
	await summary({ all: true }, 413);
	await summary({ brands: ['many'] });
	await summary({ brands: ['many'], recipeIds: [t.id('other')] }, 413);
	await t.sql(
		`INSERT INTO recipes (user_id, name, total_servings)
		 SELECT $1, 'Recipe ' || n, 1 FROM generate_series(1, 1000) n`,
		[user.id]
	);
	await summary({ includeRecipes: 'all' }, 413);
});
