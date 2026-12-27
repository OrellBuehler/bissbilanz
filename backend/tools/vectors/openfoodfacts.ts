import { ALL_NUTRIENTS } from '$lib/nutrients';
import { dropPlaceholderZeros } from '$lib/server/nutrient-extract';
import { lookupProduct, parseRetryAfter } from '$lib/server/openfoodfacts';
import { labelsFromCategoriesTags } from '$lib/server/openfoodfacts-labels';
import { randomizer, record, write } from './lib';

const r = randomizer(11);

const scalars = [
	undefined,
	null,
	true,
	false,
	0,
	1,
	2,
	3.0,
	4,
	5,
	2.5,
	-1,
	0.05,
	0.049,
	20,
	19.999,
	1.005,
	0.1234567,
	100,
	101,
	1000,
	1001,
	100000,
	1e9,
	1e-9,
	-0,
	'',
	' ',
	'0',
	'1',
	' 3 ',
	'0x3',
	'4.0',
	'12,5',
	'12.5 g',
	'.5',
	'-3',
	'Infinity',
	'NaN',
	'a',
	'e',
	'E',
	' brand ',
	'\u0000x\u0000',
	'ü'.repeat(120),
	'https://example.com/a.jpg',
	' http://x\n.ch/ ',
	'http://',
	'//x.ch',
	'data:,x',
	[],
	['2'],
	[null],
	[[]],
	[true],
	[1, 2],
	{},
	{ a: 1 },
	['en:e330', 3, '', 'en:colas']
];
const any = () => r.pick(scalars);

const offKeys = ALL_NUTRIENTS.flatMap((n) => (n.offKey ? [n.offKey] : []));
const nutriments = () => {
	if (r.chance(0.1)) return any();
	const out: Record<string, unknown> = {};
	for (const key of [
		'energy-kcal_100g',
		'proteins_100g',
		'carbohydrates_100g',
		'fat_100g',
		'fiber_100g',
		'sodium_100g',
		'salt_100g',
		...offKeys
	]) {
		if (r.chance(0.35))
			out[key] = r.chance(0.6) ? r.pick([0, 0, 0.001, 0.05, 1.234, 25, '0', '3.7']) : any();
	}
	return out;
};

const fields = [
	'product_name',
	'brands',
	'nutriscore_grade',
	'nova_group',
	'additives_tags',
	'ingredients_text',
	'image_front_url',
	'categories_tags',
	'quantity',
	'serving_size'
];

const responses: unknown[] = [null, 1, 'x', [], {}, { status: null }, { status: 1 }, { status: 0 }];
for (let i = 0; i < 500; i++) {
	const product: Record<string, unknown> = { nutriments: nutriments() };
	for (const field of fields) {
		const value = any();
		if (value !== undefined) product[field] = value;
	}
	responses.push({ status: r.chance(0.9) ? 1 : any(), product: r.chance(0.95) ? product : any() });
}

const lookup = [];
for (const response of responses) {
	const body = JSON.stringify(response);
	globalThis.fetch = (async () => new Response(body)) as unknown as typeof fetch;
	const result = await lookupProduct('1234567890');
	lookup.push({ args: [body], result });
}

const now = Date.UTC(2026, 6, 1, 12);
const retryAfter = record(
	parseRetryAfter,
	[
		null,
		'',
		' ',
		'0',
		'5',
		' 7 ',
		'3600',
		'999999',
		'9'.repeat(400),
		'soon',
		'Wed, 01 Jul 2026 12:00:30 GMT',
		'Wed, 01 Jul 2026 11:00:00 GMT',
		'2026-07-01T12:00:00.001Z',
		'2030-01-01'
	].map((value) => [value, now] as [string | null, number])
);

const tagParts = [
	'',
	'en',
	'fr',
	'and',
	'colas',
	'sweet',
	'snacks',
	'bananas',
	'foods',
	'a1',
	'Pâtes',
	' '
];
const tag = () =>
	r.pick(['en:', 'en:', 'en:', 'fr:', '']) +
	Array.from({ length: 1 + r.int(3) }, () => r.pick(tagParts)).join(r.pick(['-', '-', '--', ' ']));
const labels = record(
	labelsFromCategoriesTags,
	Array.from({ length: 300 }, () => [Array.from({ length: r.int(12) }, tag)] as [string[]])
);

const values = [null, 0, 0.049, 0.05, 1, 19, 20, 400];
const drop = record(
	dropPlaceholderZeros,
	Array.from({ length: 200 }, () => {
		const out: Record<string, number | null> = {};
		for (const key of [
			'sodium',
			'salt',
			'sugar',
			'saturatedFat',
			'cholesterol',
			'calcium',
			'transFat'
		])
			if (r.chance(0.8)) out[key] = r.pick(values);
		return [out] as [Record<string, number | null>];
	})
);

const refusals = [];
const answers: [number, string, Record<string, string>][] = [
	[404, '', {}],
	[403, '', {}],
	[429, '', { 'retry-after': '30' }],
	[500, '', { 'retry-after': 'soon' }],
	[503, 'busy', { 'retry-after': '999999' }],
	[200, '<html>', {}],
	[200, '{"status":1,"product":[]}', {}],
	[200, '{"status":"x"}', {}],
	[200, '{"status":0}', {}],
	[200, '{"status":1,"product":{"product_name":"Ovo"}}', {}]
];
for (const [status, body, headers] of answers) {
	globalThis.fetch = (async () =>
		new Response(body, { status, headers })) as unknown as typeof fetch;
	const { error: _, ...result } = (await lookupProduct('1234567890')) as Record<string, unknown>;
	refusals.push({ args: [status, body, headers], result });
}

write('openfoodfacts', { lookup, retryAfter, labels, drop, refusals });
