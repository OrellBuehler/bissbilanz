import { createSwissFoodClient, type SwissFoodClient } from '$lib/server/swiss-foods/client';
import {
	isSwissQuery,
	mapSwissDetail,
	normalizeSwissQuery,
	rankSwissHits,
	swissDetailSchema,
	swissNameRank
} from '$lib/server/swiss-foods/mapping';
import { randomizer, record, write } from './lib';

const r = randomizer(5);

const words = [
	'Milch',
	'Vollmilch',
	'Milchschokolade',
	'Ei',
	'Hühnerei',
	'Eiweiss',
	'roh',
	'ganz',
	'(Durchschnitt)',
	'Kuh-Milch',
	',',
	'3.5%',
	'a_b',
	'Äpfel',
	'A\u0308pfel',
	'İ',
	'ß',
	'🥚',
	'½',
	'٣',
	''
];
const name = () =>
	Array.from({ length: r.int(5) }, () => r.pick(words)).join(r.pick([' ', ' ', ', ', '  ', '\t']));
const queries = [
	'milch',
	'Ei',
	'ei ',
	'äpfel',
	'A\u0308PFEL',
	'%_',
	'ß',
	'e',
	'x'.repeat(120),
	'🥚🥚'
];

const normalize = record(
	normalizeSwissQuery,
	[...queries, ...Array.from({ length: 200 }, name), 'a'.repeat(99) + '🥚'].map(
		(q) => [q] as [string]
	)
);
const isQuery = record(
	isSwissQuery,
	[...queries, ...words].map((q) => [q, 2] as [string, number])
);
const rank = record(
	swissNameRank,
	Array.from({ length: 600 }, () => [r.pick([...queries, ...words]), name()] as [string, string])
);
const ranking = record(
	rankSwissHits,
	Array.from({ length: 80 }, () => [
		r.pick(['milch', 'ei', 'roh']),
		Array.from({ length: r.int(30) }, (_, i) => ({
			foodId: i,
			dbid: i,
			name: name(),
			category: null,
			generic: r.chance(0.5)
		}))
	]) as Parameters<typeof rankSwissHits>[]
);

const codes = [
	'ENERCC',
	'ENERCJ',
	'PROT625',
	'CHO',
	'FAT',
	'FIBT',
	'FASAT',
	'NA',
	'NACL',
	'VITD',
	'VITARAE',
	'F18:3CN3',
	'F20:5CN3',
	'F22:6CN3',
	'F18:2CN6',
	' CA ',
	'XXX'
];
const value = () => {
	if (r.chance(0.1))
		return r.pick<unknown>([null, 1, [], {}, { component: {} }, { component: { code: 5 } }]);
	const row: Record<string, unknown> = { component: { code: r.pick(codes) } };
	if (r.chance(0.85))
		row.value = r.chance(0.9)
			? r.pick([0, 1, 2.5, 100, 0.0001234, 1234.5678, -1])
			: r.pick([null, '1']);
	if (r.chance(0.5))
		row.valueTypeCode = r.pick(['', 'LT', ' bl ', 'BLX', 'tr', 'BQ', 'BE', null, 3]);
	if (r.chance(0.8))
		row.unit = r.pick([
			{ code: 'g' },
			{ code: 'mg' },
			{ code: 'µg' },
			{ code: 'kJ' },
			{ code: '' },
			{},
			null
		]);
	return row;
};
const details: unknown[] = [null, 1, [], {}];
for (let i = 0; i < 300; i++) {
	const detail: Record<string, unknown> = {
		id: r.pick([1, 351760, 0]),
		foodid: r.pick([290, 7]),
		name: r.pick([' Hühnerei ', 'Ei', ' ']),
		values: Array.from({ length: r.int(30) }, value)
	};
	if (r.chance(0.6)) detail.isgeneric = r.pick([true, false, null]);
	if (r.chance(0.6))
		detail.categories = r.pick<unknown>([
			null,
			[],
			[{ name: 'Eier' }, { name: ' ' }, { name: ' Frisch ' }],
			[{ name: 1 }],
			'x'
		]);
	if (r.chance(0.08))
		detail[r.pick(['id', 'foodid', 'name', 'values', 'isgeneric'])] = r.pick<unknown>([
			null,
			'1',
			1.5,
			1e30,
			'',
			{}
		]);
	details.push(detail);
}
const detail = details.map((body) => {
	const parsed = swissDetailSchema.safeParse(body);
	return { args: [body], result: parsed.success ? mapSwissDetail(parsed.data) : null };
});

// Each answer is read by a client of its own, so no cooldown carries over.
const answers: [string, number, string][] = [];
const bodies: unknown[] = [
	null,
	[],
	{},
	1,
	'x',
	[1],
	[0],
	[5, 6],
	[1.5],
	1.5,
	{ versiontext: ' V 7.1 ' },
	{ versiontext: '' },
	{ versiontext: 7 },
	[
		{ id: 1, foodid: 2, foodName: ' Ei ', generic: null, categoryNames: ' ' },
		{ id: 2, foodid: 3, foodName: 'Ei', categoryNames: 4 },
		{ id: 3, foodid: 3, foodName: '  ' },
		{ id: '4', foodid: 3, foodName: 'x' },
		{ id: 5, foodid: 6, foodName: 'y', generic: 'yes' },
		null
	]
];
for (const operation of ['list', 'detail', 'version', 'dbid']) {
	for (const body of bodies) answers.push([operation, 200, JSON.stringify(body)]);
	for (const status of [404, 403, 429, 500, 400]) answers.push([operation, status, '']);
	answers.push([operation, 200, 'not json']);
}
const run: Record<string, (client: SwissFoodClient) => Promise<unknown>> = {
	list: (client) => client.listFoods('ei & co', 'de'),
	detail: (client) => client.foodDetail(290, 'en'),
	version: (client) => client.dbVersion(),
	dbid: (client) => client.dbidForFood(290)
};
const client = [];
for (const [operation, status, body] of answers) {
	let path = '';
	const instance = createSwissFoodClient({
		enabled: true,
		fetch: (async (url: string) => {
			path = url.split('/BLV-api')[1];
			return new Response(body, { status });
		}) as unknown as typeof fetch
	});
	const args = [operation, status, body];
	try {
		const result = await run[operation](instance);
		client.push({ args, result: { path, result } });
	} catch (error) {
		client.push({ args, result: { path, error: (error as Error).message } });
	}
}

write('swissfoods', { normalize, isQuery, rank, ranking, detail, client });
