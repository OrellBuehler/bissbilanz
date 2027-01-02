import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { node } from './zod-ir';
import { addPrivateSchemas, loadSchemas, root, type Schema } from './zod-load';

const schemas = await loadSchemas();
const { z } = await import('zod');
const { safeParse, safeParseAsync, getParseErrorMessage } = await import(
	join(root, 'node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-compat.js')
);
const { ALL_NUTRIENT_KEYS } = await import(join(root, 'src/lib/nutrients.ts'));

let seed = 0;
const random = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n: number) => Math.floor(random() * n);
const pick = <T>(values: T[]) => values[int(values.length)];
const chance = (p: number) => random() < p;

const uuid = '123e4567-e89b-12d3-a456-426614174000';
const uuids = [
	uuid,
	'00000000-0000-0000-0000-000000000000',
	'ffffffff-ffff-ffff-ffff-ffffffffffff',
	'123E4567-E89B-42D3-B456-426614174000',
	'123e4567-e89b-92d3-a456-426614174000',
	'123e4567-e89b-12d3-7456-426614174000',
	'123e4567e89b12d3a456426614174000',
	'{123e4567-e89b-12d3-a456-426614174000}',
	`${uuid}\n`,
	'not-a-uuid',
	''
];
const dates = [
	'2026-03-15',
	'2024-02-29',
	'2000-02-29',
	'1900-02-29',
	'2026-02-29',
	'2026-02-31',
	'2026-04-31',
	'2026-13-01',
	'2026-00-10',
	'1899-12-31',
	'1900-01-01',
	'2100-12-31',
	'2101-01-01',
	'0000-01-01',
	'0099-03-01',
	'2026-3-5',
	'2026-03-15T10:00:00Z',
	' 2026-03-15',
	'2026-03-15\n',
	'15.03.2026',
	'',
	'abc'
];
const datetimes = [
	'2026-03-15T12:30:00Z',
	'2026-03-15T12:30:00+01:00',
	'2026-03-15T12:30:00.123456-05:30',
	'2026-03-15T12:30:00',
	'2026-03-15T12:30Z',
	'2026-03-15t12:30:00z',
	'2026-03-15 12:30:00Z',
	'2026-03-15T24:00:00Z',
	'2026-03-15T12:30:00+24:00',
	'2026-03-15T12:30:00+0100',
	'2026-02-29T12:00:00Z',
	'2028-02-29T23:59:59+23:59',
	'2026-03-15T11:00:00Z',
	'2026-03-16T12:30:00Z',
	'2026-03-15',
	'',
	'later'
];
const slugIds = [
	'chest-upper',
	'back_squat',
	'x',
	'a--b',
	'-a',
	'a-',
	'Chest',
	'a b',
	'ä',
	'x'.repeat(64),
	'x'.repeat(65),
	''
];
const regexSamples: Record<string, string[]> = {
	'^\\d{4}-\\d{2}-\\d{2}$': dates,
	'^([01]\\d|2[0-3]):[0-5]\\d$': ['08:00', '00:00', '23:59', '24:00', '8:00', '12:60', ''],
	'^\\d{2}:\\d{2}$': ['08:00', '99:99', '8:00', '08:00:00', ''],
	'^\\d{1,9}$': ['1', '123456789', '1234567890', '-1', '1.5', ''],
	'^r[0-9]{1,6}$': ['r1', 'r123456', 'r1234567', 'f1', 'R1', ''],
	'^f[0-9]{1,6}$': ['f1', 'f2', 'f123456', 'f', 'r1', ''],
	'^\\d{4}-\\d{2}$': [
		'2026-03',
		'2026-13',
		'2026-00',
		'2026-12',
		'2026-3',
		'2026',
		'',
		'2026-03-01'
	],
	'^\\/uploads\\/[a-f0-9-]+\\.webp$': [
		'/uploads/abc-123.webp',
		'/uploads/ABC.webp',
		'abc.webp',
		''
	],
	'^(\\/uploads\\/)?[a-f0-9-]+\\.webp$': ['/uploads/abc.webp', 'abc-1.webp', '/uploads/x.png', ''],
	'^[a-f0-9]{64}$': ['a'.repeat(64), 'A'.repeat(64), 'a'.repeat(63), ''],
	'^[A-Za-z0-9\\-_]{43}$': [
		'a'.repeat(43),
		'A-_9'.repeat(10) + 'abc',
		'a'.repeat(42),
		'!'.repeat(43)
	],
	'^(name|brand):\\S': [
		'name:apple',
		'brand:migros',
		'name: x',
		'name:\u00a0x',
		'name:\u2028x',
		'name:\u000bx',
		'name:\u0085x',
		'name:\ufeffx',
		'Name:apple',
		'name:',
		'other:x',
		'name:apple pie'
	],
	'^[0-9a-fA-F]+$': ['ab'.repeat(32), 'AF09'.repeat(16), 'g'.repeat(64), 'ab', 'a'.repeat(401)],
	'^images\\/[a-z0-9]+\\.(webp|jpe?g|png)$': [
		'images/a1.webp',
		'images/a.jpg',
		'images/a.jpeg',
		'images/a.gif',
		'images/../a.png',
		''
	],
	'^(produce|bakery|chilled|frozen|pantry|drinks|snacks|household|other|order:.+)$': [
		'produce',
		'other',
		'order:Migros',
		'order:',
		'order:a\nb',
		'order:a\u2028b',
		'Produce',
		'meat'
	],
	'^\\d+$': ['10', '0', '007', '1e3', '-1', ' 1', ''],
	'^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$': [
		'com.example.app',
		'a.b',
		'app',
		'com..app',
		'com.app.',
		''
	],
	'^[a-z0-9]+(?:[-_][a-z0-9]+)*$': slugIds,
	'^[a-z0-9]+(?:-[a-z0-9]+)*$': slugIds
};
const rules = [
	'FREQ=DAILY',
	'freq=daily;interval=3',
	'RRULE:FREQ=WEEKLY;BYDAY=TH,MO,TH;INTERVAL=2',
	'FREQ=MONTHLY;BYMONTHDAY=-1,15,1',
	' FREQ = WEEKLY ; BYDAY = SU , MO ',
	'FREQ=DAILY;INTERVAL=1',
	'FREQ=DAILY;INTERVAL=365',
	'FREQ=DAILY;INTERVAL=366',
	'FREQ=WEEKLY;INTERVAL=53;BYDAY=MO',
	'FREQ=WEEKLY',
	'FREQ=MONTHLY;BYMONTHDAY=32',
	'FREQ=DAILY;COUNT=3',
	'FREQ=YEARLY',
	'FREQ=DAILY;FREQ=DAILY',
	'FREQ=DAILY;',
	'RRULE:',
	'',
	'x'.repeat(121),
	'FREQ=DAILY' + ' '.repeat(110),
	'FREQ=DAILY' + ' '.repeat(111)
];
const urls = [
	'/uploads/a.webp',
	'//evil.example/a',
	'/',
	'http://example.com/a.png',
	'https://example.com',
	'HTTPS://example.com',
	'ftp://example.com',
	'example.com/a',
	'https:/x',
	''
];
const endpoints = [
	'https://fcm.googleapis.com/fcm/send/abc',
	'https://android.googleapis.com/x',
	'https://web.push.apple.com/abc',
	'https://updates.push.services.mozilla.com/wpush/v2/abc',
	'https://db5p.notify.windows.com/?token=abc',
	'https://.notify.windows.com/x',
	'https://notify.windows.com/x',
	'https://FCM.GoogleAPIs.com/x',
	'https://fcm.googleapis.com:443/x',
	'https://fcm.googleapis.com:8443/x',
	'https://fcm.googleapis.com:65536/x',
	'https://fcm.googleapis.com:/x',
	'https://fcm.googleapis.com:8a/x',
	'https://user@fcm.googleapis.com/x',
	'https://:pw@fcm.googleapis.com/x',
	'https://@fcm.googleapis.com/x',
	'https://:@fcm.googleapis.com/x',
	'https://evil.com@fcm.googleapis.com/x',
	'https://fcm.googleapis.com@evil.com/x',
	'http://fcm.googleapis.com/x',
	'https:fcm.googleapis.com/x',
	'https:\\\\fcm.googleapis.com\\x',
	'https:////fcm.googleapis.com/x',
	'  https://fcm.googleapis.com/x  ',
	'ht\ttps://fcm.google\napis.com/x',
	'https://fcm%2egoogleapis.com/x',
	'https://ｆｃｍ.googleapis.com/x',
	'https://fcm。googleapis。com/x',
	'https://fcm.googleapis.com./x',
	'https://fcm.googleapis.com.evil.com/x',
	'https://evil.com/fcm.googleapis.com',
	'https://evil.com#.notify.windows.com',
	'https://evil.com\\.notify.windows.com',
	'https://xn--a.notify.windows.com/x',
	'https://bücher.notify.windows.com/x',
	'https://a_b.notify.windows.com/x',
	'https://a b.notify.windows.com/x',
	'https://%00.notify.windows.com/x',
	'https://[::1]/x',
	'https://[::1/x',
	'https://127.0.0.1/x',
	'https://999.999.999.999/x',
	'https://1.2.3.4.5/x',
	'https://0x7f.1/x',
	'https://example.123/x',
	'https://',
	'https:///',
	'//fcm.googleapis.com/x',
	'fcm.googleapis.com',
	'mailto:a@b.c',
	'file:///etc/passwd',
	'file://a b/',
	'file:',
	'a:',
	':a',
	'1a:b',
	'foo://exa mple/',
	'foo://example:99999/',
	'foo://:80/',
	'foo:///x',
	'foo://[zz]/',
	'data:text/plain,hi',
	'ws://localhost:3000',
	'http://[1:2:3:4:5:6:7:8]',
	'http://[::ffff:192.168.0.1]/',
	'http://[fe80::1%25eth0]/',
	'http://256.256.256.256',
	'http://4294967295',
	'http://4294967296',
	'http://09',
	'http://1.2.3.09',
	'',
	'not a url'
];
const zones = [
	'Europe/Zurich',
	'europe/zurich',
	'UTC',
	'utc',
	'GMT',
	'US/Pacific',
	'Asia/Calcutta',
	'+01:00',
	'-0530',
	'+01',
	'+24:00',
	'+23:59',
	'+1:00',
	'Etc/GMT+5',
	'Etc/GMT+13',
	'PST',
	'IST',
	'Z',
	'',
	' UTC',
	'Mars/Olympus',
	'Europe/Zürich',
	'x'.repeat(65)
];
const mealTypes = ['Breakfast', 'lunch', 'SNACK', 'snacks', 'Brunch', 'dInNeR', ' lunch', 'İ'];
const slugs = [
	'openai/gpt-5-mini',
	'openai/gpt-5-mini:free',
	'openai/gpt-5-mini:online',
	'OpenAI/gpt',
	'openai',
	'a/b/c',
	'openai/gpt-5-mini\n',
	`a/${'b'.repeat(198)}`,
	`a/${'b'.repeat(199)}`
];
const models = [
	'claude-opus-5-6',
	'claude-haiku-5-5',
	'claude-2',
	'openrouter:openai/gpt-5-mini',
	'openrouter:openai/gpt-5-mini:online',
	'openrouter:',
	''
];

const strings = [
	'',
	' ',
	'a',
	'  padded  ',
	'\ttab\n',
	'\u00a0nbsp\ufeff',
	'ünïcödé',
	'😀',
	'😀😀😀',
	'a😀b',
	'\ud800',
	'"quote"\\<>&\u2028',
	'12',
	' 12 ',
	'0x10',
	'1e3',
	'-0',
	'NaN',
	'Infinity',
	'-Infinity',
	'true',
	'false',
	'null',
	'undefined',
	'constructor'
];
const numbers = [
	0,
	-0,
	1,
	-1,
	0.5,
	1.5,
	2,
	7,
	100,
	1e21,
	1e-7,
	9007199254740991,
	Number('9007199254740993'),
	-1e300
];
const others: unknown[] = [
	null,
	true,
	false,
	[],
	[5],
	['5'],
	[null],
	[[]],
	{},
	{ a: 1 },
	{ length: 3 }
];
const anything = (): unknown => {
	const roll = int(3);
	if (roll === 0) return pick(strings);
	if (roll === 1) return pick(numbers);
	return pick(others);
};

type Def = any;
const defOf = (s: Schema): Def => s._zod.def;
const checksOf = (s: Schema): Def[] => {
	const own = s._zod.traits.has('$ZodCheck') ? [defOf(s)] : [];
	return [...own, ...(defOf(s).checks ?? []).map((c: any) => c._zod.def)];
};

/** A value the schema probably accepts. */
function valid(s: Schema, key = '', depth = 0): unknown {
	const def = defOf(s);
	const checks = checksOf(s);
	const bound = (kind: string) => checks.find((c) => c.check === kind);
	switch (def.type) {
		case 'string': {
			const format = checks.find((c) => c.check === 'string_format');
			if (format?.format === 'regex') return (regexSamples[format.pattern.source] ?? ['x'])[0];
			if (format?.format === 'uuid' || format?.format === 'guid') return uuid;
			if (format?.format === 'date') return pick(['2026-03-15', '2026-03-16', '2026-04-01']);
			if (format?.format === 'datetime') return pick(datetimes.slice(0, 3));
			if (format?.format === 'url') return endpoints[0];
			if (key === 'slug') return slugs[0];
			if (/model/i.test(key)) return models[0];
			if (key === 'id' && checks.some((c) => c.check === 'custom')) return models[3];
			if (key === 'endpoint') return pick(endpoints.slice(0, 5));
			if (key === 'imageUrl') return urls[0];
			if (key === 'timeZone') return 'Europe/Zurich';
			if (key === 'mealType') return 'Lunch';
			if (key === 'scheduleRule' && checks.some((c) => c.check === 'custom'))
				return pick(rules.slice(0, 5));
			if (key === 'visibleNutrients') return pick(ALL_NUTRIENT_KEYS as string[]);
			const min = bound('min_length')?.minimum ?? 0;
			const max = bound('max_length')?.maximum ?? 20;
			const length = Math.min(Math.max(min, 1 + int(8)), max);
			return 'abcdefghij'.repeat(Math.ceil(length / 10)).slice(0, length);
		}
		case 'number': {
			const low = bound('greater_than');
			const high = bound('less_than');
			const min = low ? low.value + (low.inclusive ? 0 : 1) : 0;
			const max = high ? high.value : min + 100;
			return Math.min(min + int(5), max);
		}
		case 'boolean':
			return chance(0.5);
		case 'enum':
			return pick(Object.values(def.entries));
		case 'literal':
			return def.values[0];
		case 'unknown':
		case 'any':
			return anything();
		case 'never':
			return 'x';
		case 'object': {
			const out: Record<string, unknown> = {};
			for (const [k, v] of Object.entries<any>(def.shape)) {
				if (v._zod.optin !== undefined && (depth > 2 || chance(0.4))) continue;
				out[k] = valid(v, k, depth + 1);
			}
			return out;
		}
		case 'array': {
			const min = bound('min_length')?.minimum ?? 0;
			const max = bound('max_length')?.maximum ?? 5;
			const length = Math.min(Math.max(min, int(3)), max);
			return Array.from({ length }, () => valid(def.element, key, depth + 1));
		}
		case 'record': {
			const out: Record<string, unknown> = {};
			const keys = checksOf(def.keyType).some((c) => c.pattern?.source in regexSamples)
				? ['chest', 'back-upper', 'calves', 'neck', 'abs']
				: (ALL_NUTRIENT_KEYS as string[]);
			for (let i = int(3); i >= 0; i--) {
				out[pick(keys)] = valid(def.valueType, key, depth + 1);
			}
			return out;
		}
		case 'union':
			return valid(pick<Schema>(def.options), key, depth);
		case 'optional':
		case 'nullable':
		case 'default':
		case 'prefault':
			return valid(def.innerType, key, depth);
		case 'pipe':
			if (def.reverseTransform) return pick(['true', 'no', 'ON']);
			return valid(def.in._zod.def.type === 'transform' ? def.out : def.in, key, depth);
		case 'transform':
			return pick(strings);
		default:
			throw new Error(`no sample for ${def.type}`);
	}
}

/** Values at and around the limits of a schema, and the awkward ones for its type. */
function edges(s: Schema, key = '', depth = 0): unknown[] {
	const def = defOf(s);
	const checks = checksOf(s);
	const out: unknown[] = [];
	switch (def.type) {
		case 'string': {
			out.push(...strings, 1, true, null, [], {}, ['a'], { length: 0 }, { length: 100000 });
			out.push({ length: 'abc' }, { length: null });
			for (const c of checks) {
				const lengths: number[] = [];
				if (c.check === 'min_length') lengths.push(c.minimum - 1, c.minimum);
				if (c.check === 'max_length' && c.maximum <= 12000) lengths.push(c.maximum, c.maximum + 1);
				for (const n of lengths.filter((n) => n >= 0)) {
					out.push('x'.repeat(n), ' '.repeat(n), ` ${'x'.repeat(n)} `);
					if (n <= 300) out.push('😀'.repeat(n), Array(n).fill('a'));
				}
				if (c.check !== 'string_format') continue;
				if (c.format === 'regex') out.push(...(regexSamples[c.pattern.source] ?? []));
				if (c.format === 'uuid' || c.format === 'guid') out.push(...uuids);
				if (c.format === 'date') out.push(...dates);
				if (c.format === 'datetime') out.push(...datetimes);
				if (c.format === 'url') out.push(...endpoints);
			}
			if (key === 'slug') out.push(...slugs);
			if (/model/i.test(key)) out.push(...models);
			if (key === 'id') out.push(...models);
			if (key === 'endpoint') out.push(...endpoints);
			if (key === 'imageUrl') out.push(...urls);
			if (key === 'timeZone') out.push(...zones);
			if (key === 'mealType') out.push(...mealTypes);
			if (key === 'scheduleRule') out.push(...rules);
			if (key === 'visibleNutrients') out.push('protein', 'iron', 'vitaminD', 'Iron');
			break;
		}
		case 'number': {
			out.push(
				...numbers,
				...strings,
				null,
				true,
				false,
				[],
				[5],
				['5'],
				[1, 2],
				{},
				{ toString: 1 }
			);
			out.push(
				{ valueOf: 1 },
				[{ toString: 1 }],
				'5',
				'-1',
				'1.5',
				'0',
				'.5',
				'5.',
				'+5',
				'0b1',
				'0o7',
				'1_0'
			);
			for (const c of checks) {
				if (c.check === 'greater_than' || c.check === 'less_than') {
					out.push(
						c.value,
						c.value - 1,
						c.value + 1,
						c.value - 0.001,
						c.value + 0.001,
						String(c.value)
					);
				}
				if (c.check === 'multiple_of') out.push(2.03, 0.07, 0.005, 1.001, 999.99);
			}
			break;
		}
		case 'boolean':
			out.push(null, 0, 1, '', 'false', 'true', [], {}, 'yes');
			break;
		case 'enum':
			out.push(...Object.values(def.entries), null, '', 'nope', 1, true, [], {});
			out.push(String(Object.values(def.entries)[0]).toUpperCase());
			break;
		case 'literal':
			out.push(def.values[0], 'nope', null, 1, {});
			break;
		case 'array': {
			out.push(null, 'abc', 1, {}, { length: 2 }, [], [null], [1, 'a', {}]);
			const element = def.element;
			out.push([valid(element, key, depth), pick(edges(element, key, depth + 1))]);
			for (const c of checks) {
				const size = c.check === 'max_length' ? c.maximum + 1 : c.minimum - 1;
				const cost = JSON.stringify(valid(element, key, 3) ?? null).length;
				if (size >= 0 && size * cost <= 20000) {
					out.push(Array.from({ length: size }, () => valid(element, key, 3)));
					if (size > 0) out.push(Array(size).fill(null));
				}
				if (c.check === 'max_length' && c.maximum * cost <= 20000) {
					out.push(Array.from({ length: c.maximum }, () => valid(element, key, 3)));
				}
			}
			break;
		}
		case 'record': {
			out.push(null, 'x', 1, [], {}, { protein: 1 }, { nope: 1 }, { protein: -1, iron: 0 });
			out.push(
				{ protein: 'x' },
				{ '2': 1, b: 2, '1': 3 },
				JSON.parse('{"__proto__": 1, "constructor": 2}')
			);
			out.push({ protein: null, iron: 1e9, manganese: 230, sodium: 2300, vitaminD: 1e-9 });
			out.push(Object.fromEntries((ALL_NUTRIENT_KEYS as string[]).map((k, i) => [k, i + 1])));
			for (const value of edges(def.valueType, key, depth + 1).slice(0, 40))
				out.push({ iron: value });
			break;
		}
		case 'object': {
			out.push(
				null,
				'x',
				1,
				true,
				[],
				{},
				{ extra: 1 },
				valid(s, key, depth),
				valid(s, key, depth)
			);
			const entries = Object.entries<any>(def.shape);
			const base = () => {
				const full: Record<string, unknown> = {};
				for (const [k, v] of entries)
					if (depth < 2 || v._zod.optin === undefined) full[k] = valid(v, k, depth + 1);
				return full;
			};
			out.push(base(), { ...base(), unknownKey: 1, another: [2] });
			out.push({ extra: 1, ...base() }, { ...base(), ...JSON.parse('{"__proto__": {"a": 1}}') });
			out.push(Object.fromEntries(entries.map(([k]) => [k, null])));
			out.push(Object.fromEntries(entries.map(([k]) => [k, {}])));
			out.push(Object.fromEntries(entries.map(([k]) => [k, ''])));
			for (const [k, v] of entries) {
				const missing = base();
				delete missing[k];
				out.push(missing, { ...base(), [k]: null }, { ...base(), [k]: anything() });
				if (depth < 2) {
					const all = edges(v, k, depth + 1);
					const limit = depth === 0 ? Math.max(12, Math.ceil(220 / entries.length)) : 6;
					for (let i = 0; i < Math.min(all.length, limit); i++) {
						const value = all.length <= limit ? all[i] : pick(all);
						out.push({ ...base(), [k]: value });
					}
				}
			}
			break;
		}
		case 'union':
			for (const option of def.options) out.push(...edges(option, key, depth));
			break;
		case 'optional':
		case 'nullable':
		case 'default':
		case 'prefault':
			return [null, ...edges(def.innerType, key, depth)];
		case 'pipe': {
			if (def.reverseTransform) {
				return [
					'true',
					'TRUE',
					'1',
					'yes',
					'on',
					'y',
					'enabled',
					'false',
					'0',
					'no',
					'off',
					'n',
					'disabled',
					'maybe',
					'',
					' true',
					null,
					true,
					1,
					[],
					{}
				];
			}
			const next = def.in._zod.def.type === 'transform' ? def.out : def.in;
			return [null, '', ...edges(next, key, depth)];
		}
		default:
			out.push(...strings, ...numbers, ...others);
	}
	return out;
}

function mutate(value: unknown, depth = 0): unknown {
	if (chance(0.15) || depth > 3) return anything();
	if (Array.isArray(value)) {
		const copy = value.map((v) => (chance(0.5) ? mutate(v, depth + 1) : v));
		if (chance(0.3)) copy.push(anything());
		return copy;
	}
	if (value && typeof value === 'object') {
		const copy: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			if (chance(0.15)) continue;
			copy[k] = chance(0.4) ? mutate(v, depth + 1) : v;
		}
		if (chance(0.25)) copy[pick(['extra', '0', '_errors', 'constructor'])] = anything();
		return copy;
	}
	return value;
}

const q = (date: string) => ({ startDate: date, endDate: '2026-06-01' });
const meal = { date: '2026-03-15', mealType: 'lunch', servings: 1, people: 1 };
const entry = { mealType: 'lunch', servings: 1, date: '2026-03-15' };
const supplement = { name: 'D3', ingredients: [{ foodId: uuid }] };
const manifest = {
	format: 'bissbilanz.food-package',
	formatVersion: 1,
	foods: [] as unknown[],
	recipes: [] as unknown[]
};
const pFood = {
	ref: 'f1',
	name: 'x',
	servingSize: 1,
	servingUnit: 'g',
	calories: 1,
	protein: 1,
	carbs: 1,
	fat: 1,
	fiber: 1
};
const pRecipe = { ref: 'r1', name: 'x', totalServings: 1, ingredients: [] };

const id = (n: number) => `123e4567-e89b-12d3-a456-${String(n).padStart(12, '0')}`;
const liftedSet = (n: number, more = {}) => ({ id: id(n), kind: 'work', status: 'done', ...more });
const lifted = (n: number, sets: unknown[], more = {}) => ({
	id: id(n),
	exerciseId: 'Barbell-Bench-Press',
	name: ' Bench press ',
	mode: 'reps',
	restSec: 90,
	sets,
	...more
});
const sessionDoc = (items: unknown[], more = {}) => ({ activity: 'strength', items, ...more });
const sessionDocs = [
	sessionDoc([]),
	sessionDoc([lifted(1, [liftedSet(2), liftedSet(3)]), lifted(4, [liftedSet(5)])]),
	sessionDoc([lifted(1, [liftedSet(1)])]),
	sessionDoc([lifted(1, []), lifted(1, [])]),
	sessionDoc([lifted(1, [liftedSet(3)]), lifted(2, [liftedSet(3)])]),
	sessionDoc([lifted(1, [liftedSet(3), liftedSet(3)]), lifted(1, [])]),
	sessionDoc([
		lifted(1, [
			{ ...liftedSet(3), id: 'x' },
			{ ...liftedSet(4), id: 'X' }
		])
	]),
	...[[8, 12], [12, 8], [8, 8], [8], [], [1, 2, 3], [-1, 5], ['8', 12], [8.5, 9], null].map(
		(reps) =>
			sessionDoc([lifted(1, [liftedSet(2, { target: { reps }, actual: { kg: -20, reps: 8 } })])])
	),
	...[0, 0.5, 5, 5.5, 0.3, -0, null].map((effort) =>
		sessionDoc([lifted(1, [liftedSet(2, { effort, doneAt: datetimes[1] })])])
	),
	sessionDoc([], { planId: uuids[3], cardio: { easyMin: 1, moderateMin: 0, hardMin: 0.5 } }),
	sessionDoc([], { notes: 'ü'.repeat(4000), exported: Array(11).fill({}), rev: '1' }),
	sessionDoc([], { schemaVersion: 7, unknown: { a: 1 }, name: '  ' }),
	sessionDoc(Array.from({ length: 101 }, (_, i) => lifted(i, [])))
];
/** One document that is as large as it may be, and the same with one character more. */
const fullDocs = (() => {
	const schema = schemas.get('sessionDocSchema') as any;
	const items = Array.from({ length: 40 }, (_, i) => lifted(i, [], { note: '€'.repeat(1000) }));
	const doc = (notes: string) => sessionDoc(items, { notes });
	const spare = 128 * 1024 - Buffer.byteLength(JSON.stringify(schema.parse(doc(''))));
	return [spare, spare + 1].map((n) => doc('x'.repeat(n)));
})();
const planDay = (n: number, items: unknown[], more = {}) => ({
	id: id(n),
	name: 'A',
	items,
	...more
});
const planned = (n: number, more = {}) => ({
	id: id(n),
	exerciseId: 'back_squat',
	sets: [{ kind: 'work', count: 3, reps: [5, 8] }],
	...more
});
const planDocs = [
	{ repeat: 'weekdays', days: [] },
	{ repeat: 'weekdays', days: [planDay(1, [planned(2)]), planDay(3, [planned(4)])] },
	{ repeat: 'weekdays', days: [planDay(1, []), planDay(1, [])] },
	{ repeat: 'weekdays', days: [planDay(1, [planned(2), planned(2)])] },
	{ repeat: 'weekdays', days: [planDay(1, [planned(2)]), planDay(3, [planned(2)])] },
	{ repeat: 'x', days: [planDay(1, [planned(2, { sets: [{ reps: [8, 5] }] })], { weekdays: [7] })] }
];
const muscles = (n: number, value: number) =>
	Object.fromEntries(Array.from({ length: n }, (_, i) => [`m${i}`, value]));
const goal = { mainGoal: 'muscle', startDate: '2026-03-02' };
const goalDocs = [59, 60, 61].map((n) => ({
	sessionsPerWeek: 3,
	experience: 'new',
	targets: muscles(n, 10)
}));
const exerciseDocs = [
	{},
	muscles(60, 1),
	muscles(61, 0.5),
	{ chest: 1, triceps: 0.5 },
	{ chest: 0.25, triceps: 0 },
	{ chest: '1', triceps: true, Bad: 1 }
].map((contributions) => ({ equipment: 'barbell', mode: 'reps', contributions }));

/** Inputs aimed at the closures. */
const picked: Record<string, unknown[]> = {
	analyticsDateRangeSchema: [
		q('2026-06-01'),
		q('2026-06-02'),
		q('2025-05-31'),
		q('2025-05-30'),
		q('2020-01-01'),
		q('x'),
		q('2026-02-31'),
		{ startDate: null, endDate: null }
	],
	mealPlanRangeSchema: [
		{ from: '2026-01-01', to: '2027-02-04' },
		{ from: '2026-01-01', to: '2027-02-05' },
		{ from: '2026-01-02', to: '2026-01-01' },
		{ from: '1899-12-31', to: '1900-01-01' },
		{ from: 'x', to: 'y' },
		{ from: '2026-02-30', to: '2026-03-01' }
	],
	entryCreateSchema: [
		entry,
		{ ...entry, foodId: uuid },
		{ ...entry, recipeId: uuid },
		{ ...entry, quickCalories: 1 },
		{ ...entry, quickCalories: 0 },
		{ ...entry, quickCalories: '5' },
		{ ...entry, quickCalories: null },
		{ ...entry, foodId: 'bad' },
		{ ...entry, mealType: 'constructor', foodId: uuid },
		{ ...entry, mealType: '__proto__', foodId: uuid },
		{ ...entry, date: '2101-01-01', quickNutrients: { nope: 1 } }
	],
	fastingSessionUpsertSchema: [
		['2026-01-01T10:00:00Z', '2026-01-02T10:00:00Z'],
		['2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z'],
		['2026-01-01T10:00:00+02:00', '2026-01-01T09:00:00Z'],
		['2026-01-01T10:00:00Z', 'x'],
		['', 'x']
	].map(([startedAt, endedAt]) => ({ startedAt, endedAt, targetHours: 16 })),
	foodBatchSchema: ['delete', 'favorite', 'add_labels', 'remove_labels', 'set_labels', 'x'].flatMap(
		(action) =>
			[undefined, {}, { labels: [] }, { labels: ['a'] }, { labels: 'a' }, null].map((payload) => ({
				ids: [uuid],
				action,
				...(payload === undefined ? {} : { payload })
			}))
	),
	foodPackageSelectionSchema: [
		{},
		{ all: true },
		{ all: false },
		{ foodIds: [] },
		{ recipeIds: [uuid] },
		{ brands: ['  '] },
		{ brands: ['a'] },
		{ labels: ['a'] },
		{ includeRecipes: 'all' },
		{ includeRecipes: 'related' }
	],
	foodPackageManifestSchema: [
		{ ...manifest, foods: [pFood, pFood, pFood], recipes: [pRecipe, pRecipe] },
		{ ...manifest, foods: [pFood, { ...pFood, ref: 'f2' }] },
		{
			...manifest,
			foods: [
				{ ...pFood, ref: 'bad' },
				{ ...pFood, ref: 'bad' }
			]
		},
		{ ...manifest, foods: [pFood, pFood], extra: 1 }
	],
	plannedMealUpsertSchema: [
		meal,
		{ ...meal, foodId: uuid },
		{ ...meal, foodId: uuid, quickName: 'a' },
		{ ...meal, quickName: '  ' },
		{ ...meal, quickName: 'a', foodId: null }
	],
	plannedMealUpdateSchema: [
		{},
		{ foodId: uuid },
		{ foodId: uuid, recipeId: uuid },
		{ servings: -1, foodId: 'x', recipeId: 'y' }
	],
	aiTaskCreateSchema: [
		{},
		{ date: '2026-03-15' },
		{ date: '2026-03-15', description: '' },
		{ date: '2026-03-15', description: 'x' },
		{ date: '2026-03-15', photoUrls: [] },
		{ date: '2026-03-15', photoUrls: ['/uploads/a.webp'] },
		{ date: '2026-03-15', photoUrl: '/uploads/a.webp', mealType: 'snack' },
		{ date: 'bad' }
	],
	supplementCreateSchema: [
		supplement,
		{ ...supplement, scheduleType: 'daily' },
		{ ...supplement, scheduleType: 'weekly' },
		{ ...supplement, scheduleType: 'weekly', scheduleDays: [] },
		{ ...supplement, scheduleType: 'specific_days', scheduleDays: null },
		{ ...supplement, scheduleType: 'specific_days', scheduleDays: [1] },
		...rules.map((scheduleRule) => ({ ...supplement, scheduleRule })),
		{ ...supplement, scheduleRule: null },
		{ ...supplement, scheduleRule: 'bad', scheduleType: 'weekly' },
		{
			...supplement,
			scheduleType: 'daily',
			timeOfDay: 'anytime',
			reminderTimes: ['20:00', '08:00', '20:00']
		},
		{ ...supplement, ingredients: [{}, { foodId: uuid, food: {} }] }
	],
	scheduleRuleSchema: [...rules, null],
	preferencesUpdateSchema: [
		...zones.map((timeZone) => ({ timeZone })),
		{
			customNutrientReferences: {
				iron: 1,
				manganese: 230,
				fiber: 3800,
				sodium: 1e9,
				nope: 1,
				calories: 1
			}
		},
		{ customNutrientReferences: { manganese: 230.0001, iron: -1 } },
		{ customNutrientReferences: { iron: 'x', nope: 1 } },
		{
			customNutrientReferences: Object.fromEntries(
				Array.from({ length: 60 }, (_, i) => [`k${i}`, 1])
			)
		},
		{ customNutrientReferences: {} },
		{ customNutrientReferences: null },
		{ visibleNutrients: ['iron', 'x', 1] },
		{ unknown: 1, other: 2, showChartWidget: 'x' },
		{ favoriteMealTimeframes: [{ mealType: 'a', startTime: '01:00', endTime: '02:00', x: 1 }] }
	],
	reminderCreateSchema: ['meal', 'weight', 'x'].flatMap((kind) =>
		[undefined, null, '', 'Lunch'].flatMap((mealType) =>
			[undefined, [], [6, 0, 6, 3, '3', -0, 0]].map((weekdays) => ({
				kind,
				time: '08:00',
				mealType,
				weekdays
			}))
		)
	),
	reminderUpdateSchema: [undefined, 'meal', 'weight'].flatMap((kind) =>
		[undefined, null, '', 'Lunch'].map((mealType) => ({ kind, mealType, weekdays: [5, 1, 5] }))
	),
	pushSubscriptionSchema: endpoints.map((endpoint) => ({
		endpoint,
		keys: { p256dh: 'a', auth: 'b' }
	})),
	pushSubscriptionDeleteSchema: endpoints.map((endpoint) => ({ endpoint })),
	adminAiModelCreateSchema: slugs.map((slug) => ({ slug })),
	adminAiModelIdSchema: models.map((id) => ({ id })),
	adminClaudeAccessUpdateSchema: [
		{},
		{ x: 1 },
		...models.map((model) => ({ model, fallbackModels: models.slice(0, 4) })),
		{ monthlyBudgetUsd: 0.07 },
		{ monthlyBudgetUsd: 2.03 },
		{ monthlyBudgetUsd: 0.001 },
		{ monthlyBudgetUsd: 999.999 },
		{ note: null }
	],
	adminUserListQuerySchema: [
		{ q: '', access: null, sort: '', limit: '', offset: null },
		{ q: '  a  ', limit: '101', offset: '-1' },
		{ limit: '1.5', offset: '0x10' }
	],
	aiTaskListQuerySchema: [
		{ limit: null, offset: null, acknowledged: 'Yes' },
		{ limit: '', offset: '', acknowledged: '' },
		{ limit: ' 7 ', offset: 'x', acknowledged: 'maybe' }
	],
	nutrientGapsQuerySchema: [
		{ minCoverage: '' },
		{ minCoverage: '1.1' },
		{ startDate: 'x', biologicalSex: 'x' }
	],
	foodCreateSchema: urls.map((imageUrl) => ({ ...pFood, imageUrl })),
	importArchiveSchema: [...rules, null].map((scheduleRule) => ({
		supplements: [{ id: uuid, name: 'x', scheduleType: 'daily', scheduleRule }]
	})),
	importSupplementSchema: dates.map((scheduleStartDate) => ({
		id: uuid,
		name: 'x',
		scheduleType: 'daily',
		scheduleStartDate
	})),
	sessionDocSchema: [...sessionDocs, ...fullDocs],
	trainingSessionWriteSchema: [
		...sessionDocs.map((doc) => ({ date: '2026-03-15', startedAt: datetimes[0], doc })),
		...datetimes.flatMap((at) =>
			[
				[at, datetimes[0]],
				[datetimes[0], at]
			].map(([startedAt, endedAt]) => ({
				date: '2026-03-15',
				startedAt,
				endedAt,
				doc: sessionDocs[0]
			}))
		)
	],
	planDocSchema: planDocs,
	trainingPlanWriteSchema: planDocs.map((doc) => ({ name: ' A ', doc })),
	goalDocSchema: goalDocs,
	trainingGoalWriteSchema: [
		...goalDocs.map((doc) => ({ ...goal, doc })),
		...dates.map((startDate) => ({ ...goal, startDate, doc: goalDocs[0] })),
		...['2026-03-01', '2026-03-02', '2026-03-03', '', null, 'x', 5].map((endDate) => ({
			...goal,
			endDate,
			doc: goalDocs[0]
		}))
	],
	exerciseDocSchema: exerciseDocs,
	trainingExerciseWriteSchema: exerciseDocs.map((doc) => ({ name: 'Own', archived: true, doc })),
	trainingMeasurementWriteSchema: [
		{ kind: 'x', date: '2026-03-15', value: 200.5 },
		{ kind: 'knee_to_wall', date: '2026-03-15', value: 200, side: 'left', doc: { note: 'n' } },
		{ kind: 'knee_to_wall', date: '2026-03-15', value: 10 }
	],
	'mcp:get_calendar_stats': ['2026-03', '2026-13', '2026-00', 'x', '2026', '-', '1-2abc'].map(
		(month) => ({ month })
	),
	'mcp:log_food': [
		{ mealType: 'snack', servings: 'x', notes: 1 },
		{ mealType: '', servings: -1 },
		{ mealType: 'lunch', servings: '2', plannedMealId: 'x' }
	],
	'mcp:create_reminder': [{ kind: 'x', time: 'x', weekdays: [], enabled: 'false' }],
	'mcp:create_recipe': [
		{
			name: 'a',
			totalServings: 1,
			includeRecipes: [
				{ recipeId: uuid },
				{ recipeId: uuid, servings: 1, grams: 1 },
				{ recipeId: uuid, grams: '2' }
			]
		}
	],
	'mcp:create_supplement': [{ name: 'a', ingredients: [{}, { foodId: '', food: { name: 'a' } }] }]
};

const marked = (_: string, value: unknown) =>
	value === undefined || typeof value === 'function' ? '$undefined' : value;

// Constructs no request schema uses yet, so that the Go engine is held to them too.
const shape = () => ({ a: z.string().max(3), b: z.number().int().optional() });
const synthetic: Record<string, Schema> = {
	'synthetic:union': z.discriminatedUnion('kind', [
		z.object({ kind: z.literal('a'), a: z.string() }),
		z.object({ kind: z.enum(['b', 'c']), b: z.number() })
	]),
	'synthetic:strict': z.strictObject(shape()).refine(() => false, 'still runs'),
	'synthetic:loose': z.looseObject(shape()),
	'synthetic:catchall': z.object(shape()).catchall(z.number()),
	'synthetic:prefault': z.object({ a: z.string().trim().min(2).prefault(' x ') }),
	'synthetic:partial': z.object({ a: z.number().default(3), b: z.string().default('d') }).partial(),
	'synthetic:length': z.string('custom type').length(3, 'custom length').toLowerCase(),
	'synthetic:bounds': z.array(z.number().gt(1, 'above one').lt(5).multipleOf(0.5)).min(2).length(3),
	'synthetic:formats': z.object({
		i: z.number().int(),
		g: z.guid('not a guid'),
		d: z.iso.datetime(),
		u: z.url({ abort: true }).max(20)
	}),
	'synthetic:literal': z.literal([1, 'two', true, null])
} as any;
const extra: Record<string, unknown> = {};
for (const [name, schema] of Object.entries(synthetic)) {
	extra[name] = node(schema, name);
	schemas.set(name, schema);
}
picked['synthetic:union'] = [
	{ kind: 'a' },
	{ kind: 'b', b: 1 },
	{ kind: 'c', b: 'x' },
	{ kind: 'd' },
	{},
	{ kind: 1 }
];
picked['synthetic:formats'] = [
	{ i: 1.5, g: 'x', d: '2026-01-01T00:00:00+01:00', u: 'nope nope nope nope nope' },
	{ i: 1e300, g: uuid, d: '2026-01-01T00:00:00Z', u: ' https://a.ch ' },
	{ i: Number('-9007199254740993'), g: uuid, d: '2026-01-01T00:00Z', u: 'a:b' }
];
picked['synthetic:bounds'] = [[1, 5, 2.03], [2, 2.5, 3], [2, 2.3, 3], [2, 2, 2, 2], [2], ['x', 1]];

// Last, so that the random inputs of the other schemas stay as they are.
await addPrivateSchemas(schemas);

const vectors: unknown[] = [];
for (const [index, [name, schema]] of [...schemas].entries()) {
	seed = 1000 + index;
	const inputs = new Set<string>();
	const add = (value: unknown) => {
		const text = JSON.stringify(value);
		if (text !== undefined) inputs.add(text);
	};
	for (const value of picked[name] ?? []) add(value);
	for (const value of [null, '', 'x', 0, 1, true, [], [1], {}, { unknownKey: 1 }]) add(value);
	const all = edges(schema);
	for (let i = 0; i < all.length; i++) {
		if (all.length <= 420 || i < 12 || chance(420 / all.length)) add(all[i]);
	}
	for (let i = 0; i < 40; i++) add(valid(schema));
	for (let i = 0; i < 60; i++) add(mutate(valid(schema)));
	for (let i = 0; inputs.size < 70 && i < 2000; i++)
		add(chance(0.5) ? anything() : mutate(valid(schema)));

	while (inputs.size < 70) add(`value-${int(1_000_000)}`);

	const mcp = name.startsWith('mcp:') || name.startsWith('mcp-prompt:');
	for (const input of inputs) {
		const value = JSON.parse(input);
		const result = mcp ? await safeParseAsync(schema, value) : safeParse(schema, value);
		vectors.push(
			result.success
				? { s: name, in: input, out: JSON.stringify(result.data, marked) }
				: {
						s: name,
						in: input,
						format: JSON.stringify(z.formatError(result.error)),
						message: result.error.message,
						flatten: JSON.stringify(z.flattenError(result.error)),
						mcp: mcp ? getParseErrorMessage(result.error) : undefined
					}
		);
	}
}

writeFileSync(
	join(root, 'backend/internal/zod/testdata/synthetic.json'),
	JSON.stringify(extra) + '\n'
);
const path = join(root, 'backend/internal/zod/testdata/vectors.json.gz');
writeFileSync(path, Bun.gzipSync(Buffer.from(JSON.stringify(vectors)), { level: 9 }));
console.log(`${vectors.length} vectors for ${schemas.size} schemas`);
process.exit(0);
