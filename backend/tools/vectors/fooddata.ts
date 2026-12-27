import { ALL_NUTRIENTS } from '$lib/nutrients';
import { randomizer, record, write } from './lib';

// The key is read when the module loads.
process.env.FDC_API_KEY = 'test-key';
const {
	compareWithRecord,
	convertNutrientAmount,
	FDC_NUTRIENT_IDS,
	getFdcFood,
	plainFdcQuery,
	resetFdcCacheForTests,
	scaleFdcNutrients,
	searchFdcFoods,
	toFdcFood
} = await import('$lib/server/fooddata-central');

const r = randomizer(3);
const ids = [
	1003,
	1004,
	1005,
	1050,
	1079,
	1085,
	2033,
	1008,
	2047,
	2048,
	1062,
	...Object.values(FDC_NUTRIENT_IDS).flat()
];
const units = [
	'G',
	'g',
	' MG ',
	'mg',
	'UG',
	'mcg',
	'µg',
	'μg',
	'kcal',
	'KCAL',
	'kJ',
	'IU',
	'',
	'sp gr'
];
const amounts = [0, 1, 0.5, 2.3456789, 12.0000005, 100, 884, 3000, -1, 1e-9, 1e21];

const row = () => {
	const id = r.pick(ids);
	const unit = r.pick(units);
	const amount = r.chance(0.5) ? r.pick(amounts) : Math.round(r.next() * 1e6) / 1000;
	const kind = r.int(12);
	if (kind < 5) return { nutrientId: id, unitName: unit, value: amount, extra: 1 };
	if (kind < 10) return { nutrient: { id, unitName: unit }, amount };
	return r.pick<unknown>([
		null,
		5,
		[],
		{},
		{ nutrientId: String(id), unitName: unit, value: amount },
		{ nutrientId: id, unitName: unit, value: null, nutrient: { id, unitName: unit }, amount },
		{ nutrient: { id, unitName: null }, amount }
	]);
};

const records = Array.from({ length: 300 }, (_, i) => ({
	fdcId: i + 1,
	description: r.pick(['Apples, raw', 'Beef 🥩', '']),
	dataType: r.pick(['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded']),
	foodNutrients: Array.from({ length: r.int(30) }, row)
}));
const food = record(
	toFdcFood,
	records.map((rec) => [rec] as Parameters<typeof toFdcFood>)
);
const foods = records.map(toFdcFood);

const scale = record(
	scaleFdcNutrients,
	foods.slice(0, 80).map((f) => [f, r.pick([0.01, 0.3, 1, 1.5, 2.35])] as [typeof f, number])
);

const macro = () => (r.chance(0.2) ? null : r.pick([0, 0.4, 1, 3, 10, 25, 52.3, 100, 400]));
const serving = () => r.pick([0, 0.9, 2, 5, 12, 30, 57.5, 100, 210, 500]);
const compare = record(
	compareWithRecord,
	Array.from({ length: 800 }, () => [
		{
			per100g: {
				calories: macro(),
				protein: macro(),
				carbs: macro(),
				fat: macro(),
				fiber: macro()
			}
		},
		{ calories: serving(), protein: serving(), carbs: serving(), fat: serving() },
		r.pick([0.05, 0.5, 1, 2.5])
	]) as Parameters<typeof compareWithRecord>[]
);

const convert = record(
	convertNutrientAmount,
	Array.from(
		{ length: 300 },
		() => [r.pick(amounts), r.pick(units), r.pick(ALL_NUTRIENTS).unit] as const
	) as Parameters<typeof convertNutrientAmount>[]
);

const queries = [
	'Ground  BEEF, raw',
	"Ben's 2.5% milk!",
	'  ',
	'%%%',
	'Äpfel (roh) / Birnen',
	'a\u00a0b\tc\nd',
	'ß İ ǅ Ⅻ ½ ٣ 漢字 e\u0301',
	'🥩🍎',
	'x-y_z+"q"'
];
const plain = record(
	plainFdcQuery,
	queries.map((q) => [q] as [string])
);

// What the two lookups send and answer, one upstream answer at a time.
type Answer = { status: number; body: string };
let answer: Answer = { status: 200, body: '{}' };
const sent: unknown[] = [];
globalThis.fetch = (async (url: string, init: RequestInit) => {
	sent.push({ url, method: init.method, body: init.body ?? '' });
	return new Response(answer.body, { status: answer.status });
}) as unknown as typeof fetch;

const ok = (value: unknown): Answer => ({ status: 200, body: JSON.stringify(value) });
const found = ok({ foods: records.slice(0, 20), totalHits: 20 });
const steps: [string, string | number, Answer][] = [
	['search', 'apple', found],
	['search', 'APPLE!', ok({ foods: [] })],
	['get', 1, ok({})],
	['get', 2, ok(records[1])],
	['search', '!!', found],
	['search', 'bad', { status: 400, body: '' }],
	['search', 'missing', { status: 404, body: '' }],
	['search', 'limit', { status: 429, body: '' }],
	['search', 'down', { status: 500, body: '' }],
	['search', 'forbidden', { status: 403, body: '' }],
	['search', 'junk', { status: 200, body: 'junk' }],
	['search', 'null', { status: 200, body: 'null' }],
	['search', 'list', ok([])],
	['search', 'none', ok({})],
	['search', 'wrong foods', ok({ foods: 1 })],
	['search', 'wrong record', ok({ foods: [records[0], { fdcId: 1.5 }] })],
	['get', 1000, { status: 404, body: '' }],
	['get', 1001, { status: 200, body: 'null' }],
	['get', 1002, { status: 400, body: '' }],
	['get', 1003, ok({ fdcId: 1003, description: 'x', dataType: 'Branded' })],
	['get', 1004, ok({ fdcId: 1004, description: 'x', dataType: 'Foundation' })],
	['get', 1005, ok({ fdcId: 1005, description: 'x', dataType: 'Foundation', foodNutrients: null })],
	['get', 1004, { status: 500, body: '' }]
];
resetFdcCacheForTests();
const lookups = [];
for (const [kind, value, next] of steps) {
	answer = next;
	sent.length = 0;
	const args = [kind, value, next.status, next.body];
	try {
		const result =
			kind === 'search'
				? await searchFdcFoods('vectors', value as string)
				: await getFdcFood('vectors', value as number);
		lookups.push({ args, result: { sent: sent[0] ?? null, result } });
	} catch (error) {
		lookups.push({ args, result: { sent: sent[0] ?? null, error: (error as Error).message } });
	}
}

write('fooddata', { food, scale, compare, convert, plain, lookups });
