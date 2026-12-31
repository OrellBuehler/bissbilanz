import { strToU8, zipSync, type Zippable } from 'fflate';
import {
	exerciseDoc,
	fullSessionDoc,
	goalDoc,
	planDoc,
	sessionDoc
} from '../../../tests/helpers/training';
import { scenario, type Scenario, type User } from '../lib/scenario';

type Fields = Record<string, string | { name: string; content: Uint8Array | string }>;

const form = (fields: Fields) => () => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		if (typeof value === 'string') data.set(key, value);
		else data.set(key, new File([value.content as BlobPart], value.name));
	}
	return data;
};

const post = (
	t: Scenario,
	user: User | null,
	content: Uint8Array | string,
	o: { name?: string; mode?: string; format?: string; status?: number; note?: string } = {}
) => {
	const fields: Fields = { file: { name: o.name ?? 'import.json', content } };
	if (o.mode !== undefined) fields.mode = o.mode;
	if (o.format !== undefined) fields.format = o.format;
	return t.req(user, 'POST', '/api/account/import', {
		raw: form(fields),
		status: o.status,
		note: o.note
	});
};

/** Preview, commit, and the same again. */
const twice = async (
	t: Scenario,
	user: User,
	content: Uint8Array | string,
	o: { name?: string; format?: string } = {}
) => {
	await post(t, user, content, o);
	await post(t, user, content, { ...o, mode: 'commit' });
	await post(t, user, content, { ...o, mode: 'commit' });
	await post(t, user, content, { ...o, mode: 'preview' });
};

const zipped = (files: Zippable) => zipSync(files, { level: 6, mtime: Date.UTC(2026, 0, 1) });

const food = (t: Scenario, name: string, more: Record<string, unknown> = {}) => ({
	id: t.id(name),
	name,
	servingSize: 100,
	servingUnit: 'g',
	calories: 250.5,
	protein: 10,
	carbs: 20,
	fat: 5,
	fiber: 1,
	...more
});

const workout = (id: string, more: Record<string, unknown> = {}) => ({
	id,
	date: '2026-04-01',
	startedAt: '2026-04-01T18:00:00+02:00',
	doc: sessionDoc(),
	...more
});

/** A bit of everything, with rows that are new, known, foreign, doubled and unusable. */
const archive = (t: Scenario, mine: User, other: User) => {
	const id = (name: string) => t.id(name);
	const quick = (name: string, more: Record<string, unknown> = {}) => ({
		id: id(name),
		date: '2026-04-01',
		mealType: 'Lunch',
		servings: 1,
		quickCalories: 100,
		...more
	});
	return {
		formatVersion: 1,
		exportedAt: '2026-04-01T00:00:00Z',
		profile: { email: 'a@example.com' },
		foods: [
			food(t, 'Skyr 🥣', {
				barcode: ' 4001 ',
				brand: 'Emmi',
				isFavorite: true,
				rating: 5,
				ratingNote: 'gut',
				nutriScore: 'a',
				novaGroup: 1,
				ingredientsText: 'Milch',
				sodium: 0.04,
				sugar: null,
				createdAt: '2025-01-02T03:04:05.678+02:00'
			}),
			food(t, 'same barcode in the file', { barcode: '4001', createdAt: 'gestern' }),
			food(t, 'no barcode', { barcode: '   ', createdAt: '' }),
			food(t, 'two', { kind: 'supplement', calories: 0, createdAt: null }),
			food(t, 'three', { calories: 1e-7, createdAt: '2026-02-30' }),
			food(t, 'four', { extra: 'ignored' }),
			food(t, 'five', {}),
			food(t, 'six', {}),
			food(t, 'six', { name: 'six again' }),
			food(t, 'owned', { id: mine.ids.foodFull }),
			food(t, 'foreign', { id: other.ids.foodFull }),
			food(t, 'takes a barcode', { barcode: '7610000000017' })
		],
		recipes: [
			{ id: id('recipe'), name: 'Birchermüesli', totalServings: 2.5, cookedWeight: 800 },
			{ id: id('empty recipe'), name: 'empty', totalServings: 1, rating: null },
			{ id: id('bad recipe'), name: 'unknown food', totalServings: 1 },
			{ id: mine.ids.recipeFull, name: 'owned', totalServings: 1 },
			{ id: other.ids.recipeFull, name: 'foreign', totalServings: 1 }
		],
		recipeIngredients: [
			{ recipeId: id('recipe'), foodId: id('Skyr 🥣'), quantity: 150, servingUnit: 'g' },
			{
				recipeId: id('recipe'),
				foodId: id('same barcode in the file'),
				quantity: 2,
				servingUnit: 'ml',
				sortOrder: 3
			},
			{ recipeId: id('recipe'), foodId: mine.ids.foodFull, quantity: 1, servingUnit: 'cup' },
			{ recipeId: id('recipe'), foodId: other.ids.foodFull, quantity: 1, servingUnit: 'g' },
			{ recipeId: id('bad recipe'), foodId: id('nobody'), quantity: 1, servingUnit: 'g' },
			{ recipeId: mine.ids.recipeFull, foodId: id('Skyr 🥣'), quantity: 1, servingUnit: 'g' }
		],
		recipeSteps: [
			{ recipeId: id('recipe'), text: '  Rühren  ' },
			{ recipeId: id('recipe'), text: 'Essen', sortOrder: 1, imageUrl: '/uploads/a.webp' },
			{ recipeId: id('empty recipe'), text: 'x' }
		],
		supplements: [
			{ id: id('daily'), name: 'D3', scheduleType: 'daily' },
			{
				id: id('ruled'),
				name: 'Magnesium',
				scheduleType: 'daily',
				scheduleRule: 'rrule: byday=TH,mo;freq=weekly;interval=2',
				scheduleStartDate: '2026-01-05',
				isActive: false,
				sortOrder: -3,
				timeOfDay: 'evening',
				reminderTimes: ['08:00', '99:99']
			},
			{
				id: id('weekly'),
				name: 'Eisen',
				scheduleType: 'weekly',
				scheduleDays: [1, 4],
				scheduleRule: null
			}
		],
		supplementIngredients: [
			{ supplementId: id('daily'), foodId: id('two'), servings: 1 },
			{ supplementId: id('ruled'), foodId: id('nobody'), servings: 2, sortOrder: 1 },
			{ supplementId: id('nobody'), foodId: id('two'), servings: 1 }
		],
		entries: [
			quick('quick', {
				quickName: 'Rest',
				quickNutrients: { sugar: 1.5, '2': 3 },
				notes: 'n'
			}),
			quick('timed', { eatenAt: '2026-04-01T23:30:00-05:00', quickProtein: 3 }),
			quick('quick', { date: '2026-04-02' }),
			{ id: id('of food'), date: '2026-04-01', mealType: 'x', servings: 2, foodId: id('Skyr 🥣') },
			{
				id: id('of remapped'),
				date: '2026-04-01',
				mealType: 'x',
				servings: 1,
				foodId: id('same barcode in the file')
			},
			{
				id: id('of recipe'),
				date: '2026-04-01',
				mealType: 'x',
				servings: 1,
				recipeId: id('recipe')
			},
			quick('unknown food', { foodId: id('nobody') }),
			quick('unknown recipe', { recipeId: id('empty recipe') }),
			quick('unknown supplement', { supplementId: id('nobody') }),
			quick('of supplement', { supplementId: id('daily') }),
			{ id: id('nothing'), date: '2026-04-01', mealType: 'x', servings: 1 },
			quick('there', { id: mine.ids.entryFood }),
			quick('there elsewhere', { id: other.ids.entryFood })
		],
		weightEntries: [
			{ entryDate: '2026-04-01', weightKg: 80.25, notes: 'a', loggedAt: '2026-04-01T06:00:00Z' },
			{ entryDate: '2026-04-01', weightKg: 90 },
			{ entryDate: '2026-04-02', weightKg: 80, loggedAt: 'nie' },
			{ entryDate: '2026-04-03', weightKg: 79.9, loggedAt: '2' },
			{ entryDate: '2026-04-04', weightKg: 79 },
			{ entryDate: '2026-03-02', weightKg: 70 }
		],
		sleepEntries: [
			{ entryDate: '2026-04-01', durationMinutes: 451, quality: 7.5 },
			{
				entryDate: '2026-04-02',
				durationMinutes: 59,
				quality: 1,
				bedtime: '2026-04-01T23:00:00+02:00',
				wakeTime: '2026-04-02T06:00:00Z',
				wakeUps: 2,
				sleepLatencyMinutes: 3,
				deepSleepMinutes: 4,
				lightSleepMinutes: 5,
				remSleepMinutes: 6,
				source: 'watch',
				notes: 'x',
				loggedAt: '2026-04-02T07:00:00Z'
			},
			{ entryDate: '2026-04-03', durationMinutes: 60, quality: 2, bedtime: '', source: null }
		],
		dayProperties: [
			{ date: '2026-04-01', isFastingDay: true, notes: 'Notiz' },
			{ date: '2026-04-01', isFastingDay: false },
			{ date: '2026-03-02', isFastingDay: false }
		],
		reminders: [
			{ id: id('r1'), kind: 'weight', time: '07:00', weekdays: [1, 2], mealType: 'Lunch' },
			{
				id: id('r2'),
				kind: 'meal',
				time: '12:00',
				weekdays: [0],
				mealType: 'Lunch',
				enabled: false
			},
			{ id: id('r3'), kind: 'meal', time: '12:30', weekdays: [6], mealType: 'x' },
			{ id: id('r3'), kind: 'weight', time: '13:00', weekdays: [6] }
		],
		trainingSessions: [
			workout(id('w1'), { netKcal: 200, endedAt: '2026-04-01T19:00:00+02:00' }),
			workout(id('w1').toUpperCase(), { netKcal: 201 }),
			workout(id('w2'), { createdAt: '2020-01-01T00:00:00Z', doc: fullSessionDoc() }),
			workout(mine.ids.workoutRun),
			workout(other.ids.workoutRun)
		],
		trainingPlans: [
			{ id: id('p1'), name: ' Plan ', doc: planDoc() },
			{ id: id('p2'), name: 'Alt', archived: true, doc: { repeat: 'rotation', days: [] } }
		],
		trainingGoals: [
			{ id: id('g1'), startDate: '2026-03-02', mainGoal: 'health', doc: goalDoc() },
			{ id: id('g1'), startDate: '2026-03-09', mainGoal: 'health', doc: goalDoc() }
		],
		trainingExercises: [
			{ id: id('x1'), name: 'Eigene', doc: exerciseDoc() },
			{ id: mine.ids.exerciseOwn, name: 'there', doc: exerciseDoc() }
		],
		trainingMeasurements: [
			{ id: id('m1'), kind: 'knee_to_wall', date: '2026-03-02', value: 10.1, side: 'right' }
		]
	};
};

scenario('a whole archive, previewed, committed and committed again', async (t) => {
	const mine = await t.user();
	const other = await t.user();
	await twice(t, mine, JSON.stringify(archive(t, mine, other)));
});

scenario('an archive in a zip file', async (t) => {
	const user = await t.user({ empty: true });
	const json = strToU8(
		JSON.stringify({
			weightEntries: [{ entryDate: '2026-04-01', weightKg: 80 }],
			foods: [food(t, 'z')]
		})
	);
	await twice(t, user, zipped({ 'README.txt': strToU8('x'), 'bissbilanz.json': json }), {
		name: 'export.zip'
	});
	await post(t, user, zipped({ 'a/b/bissbilanz.json': [json, { level: 0 }] }), { name: 'x.bin' });
	await post(t, user, zipped({ 'xbissbilanz.json': json, 'bissbilanz.json': strToU8('{}') }));
	await post(t, user, strToU8('\ufeff\ufeff{}'), { name: 'BOM.JSON', status: 400 });
	await post(t, user, strToU8('\ufeff{"foods":[]}'));
});

scenario(
	'files that are no import',
	async (t) => {
		const user = await t.user({ empty: true });
		const json = strToU8('{"weightEntries":[]}');
		const ok = zipped({ 'bissbilanz.json': json });
		const lying = (size: number) => {
			const bytes = new Uint8Array(ok);
			const view = new DataView(bytes.buffer);
			for (let i = 0; i + 46 < bytes.length; i++) {
				if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true);
			}
			return bytes;
		};
		const noise = new Uint8Array(ok);
		noise.fill(255, 45, 55);
		const files: [string, Uint8Array | string][] = [
			['empty', ''],
			['not json', 'hello'],
			['open brace', '{'],
			['null', 'null'],
			['a number', '5'],
			['a list', '[1]'],
			['a food package', '{"format":"bissbilanz.food-package"}'],
			['a zip with nothing', zipped({})],
			['a zip without the file', zipped({ 'other.txt': json })],
			['a food package archive', zipped({ 'bissbilanz-foods.json': json })],
			['cut off', ok.slice(0, ok.length - 30)],
			['signature only', new Uint8Array([0x50, 0x4b, 3, 4])],
			['end of directory only', new Uint8Array([0x50, 0x4b, 5, 6, ...new Array(18).fill(0)])],
			['damaged data', noise],
			['declared too small', lying(5)],
			['declared empty', lying(0)],
			['declared too large', lying(30 * 1024 * 1024)],
			['declared beyond the ratio', lying(100_000)],
			['a bomb', zipped({ 'bissbilanz.json': new Uint8Array(21 * 1024 * 1024) })],
			['nested deep', '['.repeat(2000) + ']'.repeat(2000)]
		];
		for (const [note, content] of files) {
			await post(t, user, content, {
				note,
				status: note === 'declared too small' ? 400 : undefined
			});
		}
	},
	{ refusals: true }
);

scenario('what the schema refuses', async (t) => {
	const user = await t.user({ empty: true });
	await post(
		t,
		user,
		JSON.stringify({
			formatVersion: 1.5,
			foods: [{ id: 'x', servingUnit: 'stone', calories: -1 }, 5],
			recipes: {},
			entries: [{ date: '2026-02-30', servings: 0 }],
			reminders: [{ weekdays: [] }]
		}),
		{ mode: 'commit' }
	);
	await post(
		t,
		user,
		JSON.stringify({
			supplements: [
				{ id: t.id('s'), name: 's', scheduleType: 'daily', scheduleRule: 'FREQ=YEARLY' }
			],
			weightEntries: Array.from({ length: 80 }, () => ({}))
		})
	);
	await post(
		t,
		user,
		JSON.stringify({
			trainingSessions: [workout('x'), workout(t.id('w'), { endedAt: '2026-04-01T00:00:00Z' }), {}],
			trainingPlans: [{ id: t.id('p'), name: '', doc: {} }],
			trainingGoals: [
				{ id: t.id('g'), startDate: '2026-03-03', mainGoal: 'health', doc: goalDoc() },
				{ id: 'x', startDate: '2026-03-03', mainGoal: 'health', doc: goalDoc() }
			],
			trainingExercises: 'x',
			trainingMeasurements: [null]
		}),
		{ mode: 'commit' }
	);
	await post(t, user, JSON.stringify({}), { mode: 'commit' });
	await post(t, user, JSON.stringify({ formatVersion: 99 }), { mode: 'commit' });
});

const csv: [string, string][] = [
	['weight', 'date,weight_kg,notes\n2026-01-01,80.5,morning\n02.01.2026,"80,1",\n'],
	[
		'weight semicolons',
		'\ufeffDatum;Gewicht;Notiz\r\n1.2.2026;75,5;"a;b ""c"""\r\n;\r\nx;1\r\n3.2.2026;0\r\n4.2.2026;501\r\n1.2.2026;70\r\n'
	],
	['weight tabs', 'Date\tKG\n2026-01-05\t1,234.5\n2026-01-06\t12\n'],
	['weight without columns', 'weight,foo\n80,1\n'],
	['weight header only', 'date,kg\n'],
	[
		'sleep',
		'date,bedtime,wake_time,quality,notes\n2026-01-01,23:00,06:30,8,slept well\n2026-01-02,,,7,\n2026-01-03,22:00,,,\n'
	],
	[
		'sleep by hand',
		'date;duration;bedtime;wakeup\n2026-03-28;7:30;2:30;3:00\n2026-03-29;7.5;02:30;09:00\n2026-10-25;;02:30;02:00\n2026-01-04;25;x;\n2026-01-05;;25:00;07:00\n2026-01-06;8;2026-01-05T23:00:00Z;07:00\n2026-01-07;;2026-01-07T01:00:00+01:00;2026-01-07T08:00:00+01:00\n'
	],
	[
		'sleep minutes',
		'date,duration_minutes,quality\n2026-01-01,450,11\n2026-01-02,450,abc\n2026-01-03,450,1\n2026-01-03,450,2\n2026-01-04,0,3\n'
	],
	['sleep without date', 'duration\n7\n'],
	['sleep without duration', 'date,bedtime\n2026-01-01,22:00\n'],
	['schlaf', 'Datum,Schlafdauer,Dauer\n2026-01-01,1,6\n'],
	['many', 'date,kg\n' + Array.from({ length: 70 }, (_, i) => `bad${i},1\n`).join('')]
];

scenario('CSV files of other apps', async (t) => {
	let user = await t.user({ empty: true });
	for (const [index, [name, content]] of csv.entries()) {
		if (index % 6 === 0) {
			user = await t.user({ empty: true });
			await t.req(user, 'PATCH', '/api/preferences', { body: { timeZone: 'Europe/Zurich' } });
		}
		await post(t, user, content, { name: `${name}.csv` });
		await post(t, user, content, { name: `${name}.csv`, mode: 'commit' });
	}
});

scenario(
	'CSV files where the format is told',
	async (t) => {
		const user = await t.user();
		const other = await t.user({ empty: true });
		await t.req(other, 'PATCH', '/api/preferences', { body: { timeZone: 'Pacific/Chatham' } });
		for (const format of ['archive', 'weight-csv', 'sleep-csv', '']) {
			for (const content of [csv[0][1], csv[5][1], '{}', 'foo,bar\n1,2\n']) {
				await post(t, other, content, { name: 'x.csv', format, mode: 'commit' });
			}
		}
		await twice(t, user, 'date,kg\n2026-03-01,1\n2026-03-02,2\n2026-05-05,3\n', { name: 'w.csv' });
	},
	{ refusals: true }
);

scenario(
	'what the request lacks',
	async (t) => {
		const user = await t.user({ empty: true });
		const limited = await t.user({ scopes: ['mcp:access'] });
		const file = { name: 'a.json', content: '{}' };
		const forms: Fields[] = [
			{},
			{ file: '' },
			{ file: '{}' },
			{ file, mode: '' },
			{ file, mode: 'now' },
			{ file, mode: file },
			{ file, format: 'xml' },
			{ file, format: file },
			{ other: file }
		];
		for (const fields of forms) {
			await t.req(user, 'POST', '/api/account/import', { raw: form(fields) });
		}
		await t.req(user, 'POST', '/api/account/import', { body: {} });
		await t.req(user, 'POST', '/api/account/import');
		await t.req(user, 'POST', '/api/account/import', {
			raw: '--x\r\nbroken',
			headers: { 'content-type': 'multipart/form-data; boundary=x' }
		});
		await post(t, limited, '{}', { status: 403 });
		await post(t, null, '{}', { status: 401 });
		await t.req(user, 'POST', '/api/account/import', { raw: form({ file }), as: 'session' });
	},
	{ refusals: true }
);

scenario(
	'files over the limit',
	async (t) => {
		const user = await t.user({ empty: true });
		const big = (n: number) => new Uint8Array(n).fill(32);
		await post(t, user, big(20 * 1024 * 1024 + 1), { name: 'a.csv', status: 400 });
		await post(t, user, big(20 * 1024 * 1024 + 2000), { name: 'a.csv', status: 400 });
		await post(t, user, big(20 * 1024 * 1024 + 70_000), { name: 'a.csv', status: 400 });
		await t.req(user, 'POST', '/api/account/import', {
			raw: () =>
				new ReadableStream({
					start(controller) {
						controller.enqueue(big(21 * 1024 * 1024));
						controller.close();
					}
				}),
			headers: { 'content-type': 'multipart/form-data; boundary=x' },
			status: 400
		});
		const many = { length: 100_001 };
		await post(
			t,
			user,
			JSON.stringify({
				dayProperties: Array.from(many, () => ({ date: '2026-01-01', isFastingDay: true }))
			}),
			{ status: 400 }
		);
	},
	{ refusals: true }
);

scenario('twenty imports an hour', async (t) => {
	const user = await t.user({ empty: true });
	for (let i = 0; i < 20; i++) await post(t, user, '{}');
	await t.req(user, 'POST', '/api/account/import', {
		raw: form({}),
		status: 429,
		replace: [[/^(3[56]\d\d)$/, '<seconds>']]
	});
});

scenario('a commit that fails leaves nothing behind', async (t) => {
	const user = await t.user({ empty: true });
	const first = food(t, 'kept back');
	const failing: [string, Record<string, unknown>, number][] = [
		[
			'a time that is none',
			{ sleepEntries: [{ entryDate: '2026-01-01', durationMinutes: 1, quality: 1, bedtime: 'x' }] },
			500
		],
		[
			'another time that is none',
			{
				sleepEntries: [{ entryDate: '2026-01-01', durationMinutes: 1, quality: 1, wakeTime: 'x' }]
			},
			500
		],
		['a number beyond the column', { foods: [food(t, 'huge', { calories: 1e39 })] }, 500],
		[
			'a meal reminder without a meal',
			{ reminders: [{ id: t.id('r'), kind: 'meal', time: '10:00', weekdays: [1] }] },
			500
		],
		[
			'a kind nobody has',
			{
				entries: [
					{ id: t.id('n'), date: '2026-01-01', mealType: 'x', servings: 1e39, quickCalories: 1 }
				]
			},
			500
		]
	];
	for (const [note, data, status] of failing) {
		await post(t, user, JSON.stringify({ foods: [first], ...data }), {
			note,
			status,
			mode: 'commit'
		});
		await t.compareRows();
	}
});

scenario('more rows than one statement takes', async (t) => {
	const user = await t.user({ empty: true });
	const day = (i: number) =>
		new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
	const data = JSON.stringify({
		foods: Array.from({ length: 1203 }, (_, i) => food(t, `f${i}`, { barcode: `b${i}` })),
		entries: Array.from({ length: 1101 }, (_, i) => ({
			id: t.id(`e${i}`),
			date: day(i % 50),
			mealType: 'x',
			servings: 1,
			foodId: t.id(`f${i}`)
		})),
		weightEntries: Array.from({ length: 1001 }, (_, i) => ({ entryDate: day(i), weightKg: 80 }))
	});
	await twice(t, user, data);
});

scenario('an export is restored, here and by someone else', async (t) => {
	const user = await t.user();
	const other = await t.user({ empty: true });
	const exported = {} as Record<'ts' | 'go', Uint8Array>;
	await t.req(user, 'GET', '/api/account/export', {
		compare: (ts) => {
			exported.ts = ts.bytes;
			return [];
		}
	});
	const send = (who: User, mode: string) =>
		t.req(who, 'POST', '/api/account/import', {
			raw: form({ file: { name: 'export.zip', content: exported.ts }, mode })
		});
	await send(user, 'commit');
	await send(other, 'commit');
	await t.req(user, 'DELETE', '/api/account');
	await send(other, 'preview');
	await send(other, 'commit');
	await t.req(other, 'GET', '/api/account');
});

scenario('each server restores the export of the other', async (t) => {
	const user = await t.user();
	const other = await t.user({ empty: true });
	const exported = {} as Record<'ts' | 'go', Uint8Array>;
	await t.req(user, 'GET', '/api/account/export', {
		compare: (ts, go) => {
			exported.ts = ts.bytes;
			exported.go = go.bytes;
			return [];
		}
	});
	await t.req(user, 'DELETE', '/api/account');
	for (const mode of ['preview', 'commit', 'commit']) {
		await t.req(other, 'POST', '/api/account/import', {
			raw: (side) =>
				form({
					file: { name: 'export.zip', content: exported[side === 'ts' ? 'go' : 'ts'] },
					mode
				})()
		});
	}
	await t.compareRows();
});

scenario('a food whose barcode is already taken, and what points at it', async (t) => {
	const user = await t.user();
	const id = (name: string) => t.id(name);
	await twice(
		t,
		user,
		JSON.stringify({
			foods: [food(t, 'taken', { barcode: '7610000000017' })],
			recipes: [{ id: id('recipe'), name: 'r', totalServings: 1 }],
			recipeIngredients: [
				{ recipeId: id('recipe'), foodId: id('taken'), quantity: 1, servingUnit: 'g' }
			],
			entries: [
				{ id: id('entry'), date: '2026-04-01', mealType: 'x', servings: 1, foodId: id('taken') }
			]
		})
	);
	await t.compareRows();
});

scenario('foods merged by barcode keep their amounts', async (t) => {
	const user = await t.user({ empty: true });
	const id = (name: string) => t.id(name);
	const own: [string, number, string][] = [
		['m', 100, 'g'],
		['v', 250, 'ml'],
		['c', 1, 'cup'],
		['k', 1.5, 'kg'],
		['z', 3, 'oz']
	];
	for (const [code, servingSize, servingUnit] of own) {
		await t.req(user, 'POST', '/api/foods', {
			body: {
				name: code,
				servingSize,
				servingUnit,
				calories: 100,
				protein: 1,
				carbs: 1,
				fat: 1,
				fiber: 1,
				barcode: code
			},
			status: 201
		});
	}
	const theirs: [string, number, string][] = [
		['30g', 30, 'g'],
		['2lb', 2, 'lb'],
		['300ml', 300, 'ml'],
		['2tbsp', 2, 'tbsp'],
		['0.33l', 0.33, 'l'],
		['7floz', 7, 'fl_oz']
	];
	const pairs = own.flatMap(([code]) => theirs.map((serving) => ({ code, serving })));
	const name = ({ code, serving }: (typeof pairs)[number]) => `${serving[0]} for ${code}`;
	const units = ['g', 'oz', 'ml', 'cl', 'cup', 'tsp'];
	await twice(
		t,
		user,
		JSON.stringify({
			foods: [
				...pairs.map((pair) =>
					food(t, name(pair), {
						barcode: ` ${pair.code}`,
						servingSize: pair.serving[1],
						servingUnit: pair.serving[2]
					})
				),
				food(t, 'first in the file', { barcode: 'new', servingSize: 40 }),
				food(t, 'second in the file', { barcode: 'new ', servingSize: 2, servingUnit: 'cl' })
			],
			recipes: pairs.map((pair) => ({
				id: id(`recipe ${name(pair)}`),
				name: name(pair),
				totalServings: 2
			})),
			recipeIngredients: pairs.flatMap((pair) => [
				...units.map((servingUnit, sortOrder) => ({
					recipeId: id(`recipe ${name(pair)}`),
					foodId: id(name(pair)),
					quantity: 1.1 * (sortOrder + 1),
					servingUnit,
					sortOrder
				})),
				{
					recipeId: id(`recipe ${name(pair)}`),
					foodId: id('second in the file'),
					quantity: 3,
					servingUnit: 'tbsp',
					sortOrder: 9
				}
			]),
			supplements: [{ id: id('supplement'), name: 's', scheduleType: 'daily' }],
			supplementIngredients: [...pairs.map(name), 'second in the file'].map((food, sortOrder) => ({
				supplementId: id('supplement'),
				foodId: id(food),
				servings: 1.5,
				sortOrder
			})),
			entries: [...pairs.map(name), 'first in the file', 'second in the file'].map((food) => ({
				id: id(`entry ${food}`),
				date: '2026-04-01',
				mealType: 'Lunch',
				servings: 0.7,
				foodId: id(food)
			}))
		})
	);
	await t.compareRows();
	await t.req(user, 'GET', '/api/entries', { query: { date: '2026-04-01' } });
	await t.req(user, 'GET', '/api/recipes');
});

scenario('foods named by the id of the food that has their barcode', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const owned = user.ids.foodFull;
	const id = (name: string) => t.id(name);
	await twice(
		t,
		user,
		JSON.stringify({
			foods: [
				food(t, 'copy', { barcode: '7610000000017', servingSize: 50 }),
				food(t, 'foreign', { id: other.ids.foodFull, barcode: '7610000000017' })
			],
			recipes: [{ id: id('recipe'), name: 'r', totalServings: 1 }],
			recipeIngredients: [
				{ recipeId: id('recipe'), foodId: owned, quantity: 5, servingUnit: 'ml' },
				{ recipeId: id('recipe'), foodId: other.ids.foodFull, quantity: 6, servingUnit: 'ml' }
			],
			entries: [owned, id('copy'), other.ids.foodFull, user.ids.foodMin].map((foodId, i) => ({
				id: id(`entry ${i}`),
				date: '2026-04-01',
				mealType: 'x',
				servings: 1,
				foodId
			}))
		})
	);
	await t.compareRows();
});

scenario('barcodes as they are stored', async (t) => {
	const user = await t.user({ empty: true });
	const codes = ['', '', '   ', '\u00a0\n', null, undefined, ' 4002\t', '4 0 0 3', 'x'.repeat(64)];
	await twice(
		t,
		user,
		JSON.stringify({
			foods: codes.map((barcode, i) =>
				food(t, `code ${i}`, { barcode, ingredientsText: i === 8 ? 'z'.repeat(10_000) : null })
			),
			entries: codes.map((_, i) => ({
				id: t.id(`entry ${i}`),
				date: '2026-04-01',
				mealType: 'x',
				servings: 1,
				foodId: t.id(`code ${i}`)
			}))
		})
	);
	await t.compareRows();
	for (const more of [
		{ barcode: 'x'.repeat(65) },
		{ barcode: ` ${'x'.repeat(64)} ` },
		{ ingredientsText: 'z'.repeat(10_001) }
	]) {
		await post(t, user, JSON.stringify({ foods: [food(t, 'long', more)] }), { mode: 'commit' });
	}
});

scenario('days with a note, water and activity', async (t) => {
	const user = await t.user({ empty: true });
	const other = await t.user({ empty: true });
	const stored: [string, Record<string, unknown>][] = [
		['2026-04-02', {}],
		['2026-04-03', { notes: 'da' }],
		['2026-04-04', { water_ml: 0 }],
		['2026-04-05', { activity_calories: 0 }],
		['2026-04-06', { activity_note: '' }],
		['2026-04-07', { is_fasting_day: true }],
		['2026-04-08', { activity_calories_source: 'manual' }],
		['2026-04-09', {}]
	];
	for (const who of [user, other]) {
		for (const [date, columns] of stored) {
			const row = { is_fasting_day: false, ...columns };
			const names = Object.keys(row);
			await t.sql(
				`insert into day_properties (user_id, date, ${names.join(', ')})
				 values ($1, $2, ${names.map((_, i) => `$${i + 3}`).join(', ')})`,
				[who.id, date, ...Object.values(row)]
			);
		}
	}
	const full = {
		isFastingDay: false,
		notes: '  Notiz 🥣 ',
		waterMl: 1500,
		activityCalories: 420,
		activityCaloriesSource: 'health_connect',
		activityNote: 'Lauf'
	};
	const nothing = {
		notes: null,
		waterMl: null,
		activityCalories: null,
		activityCaloriesSource: null,
		activityNote: null
	};
	await twice(
		t,
		user,
		JSON.stringify({
			dayProperties: [
				...Array.from({ length: 8 }, (_, i) => ({ date: `2026-04-0${i + 1}`, ...full })),
				{ date: '2026-04-09', isFastingDay: false, ...nothing },
				{ date: '2026-04-10', isFastingDay: false },
				{ date: '2026-04-11', isFastingDay: false, activityCaloriesSource: 'manual' },
				{ date: '2026-04-12', isFastingDay: true, ...nothing },
				{ date: '2026-04-13', isFastingDay: false, notes: '' },
				{ date: '2026-04-14', isFastingDay: false, waterMl: 0 },
				{ date: '2026-04-15', isFastingDay: false, activityCalories: 0 },
				{ date: '2026-04-16', isFastingDay: false, activityNote: '' },
				{ date: '2026-04-17', isFastingDay: false },
				{ date: '2026-04-17', isFastingDay: true }
			]
		})
	);
	await t.compareRows();
	await t.req(user, 'GET', '/api/day-properties', {
		query: { startDate: '2026-04-01', endDate: '2026-04-30' }
	});
	for (const day of [
		{ notes: 'n'.repeat(2000), activityNote: 'a'.repeat(200) },
		{ notes: 'n'.repeat(2001) },
		{ activityNote: 'a'.repeat(201) },
		{ waterMl: -1 },
		{ waterMl: 1.5 },
		{ waterMl: 1e9 },
		{ activityCalories: -1 },
		{ activityCalories: 0.5 },
		{ activityCalories: 1e9 },
		{ activityCaloriesSource: 'strava' },
		{ isFastingDay: undefined }
	]) {
		await post(
			t,
			user,
			JSON.stringify({ dayProperties: [{ date: '2026-05-01', isFastingDay: false, ...day }] })
		);
	}
});

scenario(
	'archives that repeat or overflow',
	async (t) => {
		const user = await t.user({ empty: true });
		const day = strToU8('{"weightEntries":[{"entryDate":"2026-04-01","weightKg":80}]}');
		const files: [string, Uint8Array | string][] = [
			[
				'two files of the name',
				zipped({ 'a/bissbilanz.json': day, 'bissbilanz.json': strToU8('{}') })
			],
			['a key twice', '{"foods":5,"foods":[]}'],
			['prototype keys', '{"__proto__":{"foods":5},"foods":[],"constructor":1}'],
			['beyond doubles', '{"weightEntries":[{"entryDate":"2026-04-01","weightKg":1e400}]}']
		];
		for (const [note, content] of files) await post(t, user, content, { note });
	},
	{ refusals: true }
);

scenario('two commits of one archive at once', async (t) => {
	const user = await t.user({ empty: true });
	const json = JSON.stringify({
		weightEntries: [{ entryDate: '2026-04-01', weightKg: 80 }],
		foods: [food(t, 'once')]
	});
	const commit = form({ file: { name: 'a.json', content: json }, mode: 'commit' });
	for (const side of ['ts', 'go'] as const) {
		const answers = await Promise.all(
			[0, 1, 2, 3].map(() =>
				fetch(`${t.url(side)}/api/account/import`, {
					method: 'POST',
					headers: {
						authorization: `Bearer ${user.token}`,
						'x-forwarded-for': t.ip,
						origin: t.url(side)
					},
					body: commit()
				})
			)
		);
		t.same(
			`statuses ${side}`,
			[200, 200, 200, 200],
			answers.map((a) => a.status)
		);
	}
	await t.compareRows();
});
