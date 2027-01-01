import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomizer } from '../../tools/vectors/lib';
import { ADMIN_PROFILE, adminFuzz, withCleanGlobals } from './admin';
import { ROOT } from './config';
import { diary, preferences } from './diary';
import { GO_ONLY_PATH } from './go-only';
import { mcp } from './mcp';
import { parsePattern, type Pattern } from './pattern';
import type { Definition, RequestOptions, Scenario, User } from './scenario';

type Schema = {
	$ref?: string;
	type?: string | string[];
	enum?: unknown[];
	const?: unknown;
	format?: string;
	pattern?: string;
	anyOf?: Schema[];
	oneOf?: Schema[];
	allOf?: Schema[];
	properties?: Record<string, Schema>;
	required?: string[];
	additionalProperties?: boolean | Schema;
	items?: Schema;
	minItems?: number;
	maxItems?: number;
	minimum?: number;
	maximum?: number;
	exclusiveMinimum?: number;
	exclusiveMaximum?: number;
	minLength?: number;
	maxLength?: number;
};
type Operation = {
	tags?: string[];
	parameters?: { name: string; in: string; required?: boolean; schema: Schema }[];
	requestBody?: { content: Record<string, { schema: Schema }> };
};
type Spec = {
	paths: Record<string, Record<string, Operation>>;
	components: { schemas: Record<string, Schema> };
};

const spec: Spec = JSON.parse(readFileSync(join(ROOT, 'docs/openapi.json'), 'utf8'));

const TEXTS = [
	...[
		'',
		' ',
		'Apfel',
		'Äpfel & Birnen',
		'  Müesli  ',
		'🥐 Gipfeli',
		'é',
		'x',
		'0',
		'null',
		'%',
		'_'
	],
	...['50% Rahm_', "O'Hara", '"quoted"', '<b>fett</b>', 'a\nb\tc', '\\', '寿司', '\u00a0nbsp', 'İ'],
	...['Breakfast', 'breakfast', 'Lunch', 'Dinner', 'Snacks', 'Brunch', 'Europe/Zurich', 'g', 'ml'],
	...['7610000000017', '4000539001234', 'apple', 'banana bread', '1e3', '-1', 'true', '2026-03-10']
];
const ODD_TEXTS = ['a\u0000b', '\ud800', 'x'.repeat(600), 'ä'.repeat(5000), '/uploads/../x.webp'];
const TIMES = [
	'T00:00:00Z',
	'T12:30:45.678Z',
	'T23:59:59+02:00',
	'T07:15:00-05:00',
	'T06:00:00.000Z'
];
const NUMBERS = [0, 1, 2, 0.5, 1.05, 2.45, 10, 33.333333, 80.4, 99.95, 100, 250, 1234.5, 2000];
const ODD_NUMBERS = [
	-1,
	-0.05,
	1e-7,
	1e21,
	3.4e38,
	1e39,
	2 ** 31,
	2 ** 53,
	0.1 + 0.2,
	1.7976931348623157e308
];
const PATTERNS: [RegExp, string[]][] = [
	[/\\d\{4\}-\\d\{2\}-\\d\{2\}|0-9\]\{4\}-/, []],
	[/\[01\]\\d|2\[0-3\]|\\d\{2\}:\\d\{2\}/, ['07:30', '00:00', '23:59', '12:05']]
];

const resolve = (schema: Schema): Schema =>
	schema.$ref ? resolve(spec.components.schemas[schema.$ref.split('/').pop()!]) : schema;

/** Random requests of one area, drawn from what the API documents and from what it does not. */
class Sequence {
	private readonly r;
	/** How often a value is not what the schema asks for. */
	private chaos = 0;
	private made: string[] = [];
	/** What a field called just `id` is the id of. */
	private area = '';

	constructor(
		seed: number,
		private readonly user: User,
		private readonly other: User,
		private readonly now: number,
		/** Values that fit a field better than anything drawn from its name. */
		private readonly hints: Record<string, string[]> = {}
	) {
		this.r = randomizer(seed);
	}

	private day() {
		const { r } = this;
		const from = r.chance(0.6) ? this.now : Date.parse('2026-03-14T12:00:00Z');
		return new Date(from + (r.int(14) - 9) * 86_400_000).toISOString().slice(0, 10);
	}

	private id(name: string) {
		const { r } = this;
		const own = Object.entries(this.user.ids);
		const kind = (name === 'id' ? this.area : name.replace(/Ids?$/i, '')).toLowerCase();
		const fitting = own.filter(([key]) => kind.length > 2 && key.toLowerCase().includes(kind));
		return r.pick([
			() => r.pick(fitting.length > 0 ? fitting : own)[1],
			() => r.pick(fitting.length > 0 ? fitting : own)[1],
			() => (this.made.length > 0 ? r.pick(this.made) : r.pick(own)[1]),
			() => (r.chance(0.3) ? r.pick(Object.values(this.other.ids)) : r.pick(own)[1]),
			() => `0000000c-0000-4000-8000-${r.int(1e9).toString(16).padStart(12, '0')}`
		])();
	}

	private junk(): unknown {
		const { r } = this;
		return r.pick<() => unknown>([
			() => null,
			() => true,
			() => r.pick(ODD_NUMBERS),
			() => r.pick(ODD_TEXTS),
			() => r.pick(TEXTS),
			() => String(r.pick(NUMBERS)),
			() => [],
			() => ({}),
			() => [null],
			() => undefined
		])();
	}

	private text(schema: Schema, name: string): unknown {
		const { r } = this;
		if (this.hints[name] && r.chance(0.85)) return r.pick(this.hints[name]);
		if (schema.format === 'uuid' || /(^id|Id|Ids)$/.test(name)) return this.id(name);
		if (schema.format === 'date-time' || /(At|Time)$/.test(name)) return this.day() + r.pick(TIMES);
		const known = PATTERNS.find(([pattern]) => schema.pattern && pattern.test(schema.pattern));
		if (known?.[1].length) return r.pick(known[1]);
		if (schema.format === 'date' || known || /date$|^(from|to)$/i.test(name)) return this.day();
		if (name === 'month') return this.day().slice(0, 7);
		if (/barcode|^code$/i.test(name))
			return r.pick(['7610000000017', '4000539001234', '20000001', 'x']);
		let text = r.chance(0.7) ? r.pick(TEXTS) : r.list(4, () => r.pick(TEXTS)).join(' ');
		if (schema.minLength && text.length < schema.minLength)
			text = text.padEnd(schema.minLength, 'a');
		if (schema.maxLength && r.chance(0.05)) text = 'y'.repeat(schema.maxLength + r.int(2));
		return text;
	}

	private number(schema: Schema): number {
		const { r } = this;
		const min = schema.minimum ?? schema.exclusiveMinimum;
		const max = schema.maximum ?? schema.exclusiveMaximum;
		const whole = schema.type === 'integer';
		const fits = (n: number) =>
			(schema.minimum === undefined || n >= schema.minimum) &&
			(schema.maximum === undefined || n <= schema.maximum) &&
			(schema.exclusiveMinimum === undefined || n > schema.exclusiveMinimum) &&
			(schema.exclusiveMaximum === undefined || n < schema.exclusiveMaximum);
		const drawn = [
			r.pick(NUMBERS),
			r.next() * 500,
			(min ?? 0) + r.next() * ((max ?? 300) - (min ?? 0)),
			...(min === undefined ? [] : [min]),
			...(max === undefined ? [] : [max])
		].map((n) => (whole ? Math.round(n) : n));
		const good = drawn.filter(fits);
		return good.length > 0 ? r.pick(good) : r.pick(drawn);
	}

	value(given: Schema, name: string, depth = 0): unknown {
		const { r } = this;
		if (r.chance(this.chaos)) return this.junk();
		const schema = resolve(given);
		if (schema.const !== undefined) return schema.const;
		if (schema.enum) return r.pick(schema.enum);
		const options = schema.anyOf ?? schema.oneOf;
		if (options) return this.value(r.pick(options), name, depth);
		if (schema.allOf) {
			return Object.assign({}, ...schema.allOf.map((part) => this.value(part, name, depth)));
		}
		const type = Array.isArray(schema.type) ? r.pick(schema.type) : schema.type;
		switch (type) {
			case 'null':
				return null;
			case 'boolean':
				return r.chance(0.5);
			case 'number':
			case 'integer':
				return this.number({ ...schema, type });
			case 'string':
				return this.text(schema, name);
			case 'array': {
				const size = Math.max(schema.minItems ?? 0, Math.min(schema.maxItems ?? 9, r.int(4)));
				return Array.from({ length: size }, () => this.value(schema.items ?? {}, name, depth + 1));
			}
			case 'object':
				return this.object(schema, name, depth);
		}
		return schema.properties ? this.object(schema, name, depth) : r.pick(TEXTS);
	}

	private object(schema: Schema, name: string, depth: number) {
		const { r } = this;
		const out: Record<string, unknown> = {};
		const often = r.pick([0.1, 0.5, 0.9]);
		for (const [key, property] of Object.entries(schema.properties ?? {})) {
			const required = schema.required?.includes(key);
			if (required ? r.chance(this.chaos) : !r.chance(often)) continue;
			out[key] = this.value(property, key, depth + 1);
		}
		if (typeof schema.additionalProperties === 'object') {
			for (const key of r.list(2, () => r.pick(TEXTS))) {
				out[key] = this.value(schema.additionalProperties, name, depth + 1);
			}
		}
		if (r.chance(this.chaos)) out.unknown = this.junk();
		return out;
	}

	private last?: [User | null, string, string, RequestOptions];

	next(operations: [string, string, Operation][]): [User | null, string, string, RequestOptions] {
		const { r } = this;
		if (this.last?.[3].headers?.['idempotency-key'] && r.chance(0.5)) return this.last;
		const [method, pattern, operation] = r.pick(operations);
		this.chaos = r.pick([0, 0, 0, 0.03, 0.15]);
		const parameters = operation.parameters ?? [];
		const path = pattern.replace(/\{(\w+)\}/g, (_, name) => {
			const found = parameters.find((p) => p.name === name);
			const area = pattern.split('/')[2].replace(/s$/, '');
			const key = name === 'id' ? `${area === 'entrie' ? 'entry' : area}Id` : name;
			const value = this.value(found?.schema ?? { type: 'string' }, key);
			const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
			return text.startsWith('{{') ? text : encodeURIComponent(text.toWellFormed()) || 'x';
		});
		const query: Record<string, string> = {};
		for (const p of parameters.filter((p) => p.in === 'query')) {
			if (!r.chance(p.required ? 1 - this.chaos : 0.4)) continue;
			const value = this.value(p.schema, p.name);
			if (value !== undefined)
				query[p.name] = typeof value === 'string' ? value : JSON.stringify(value);
		}
		const schema = operation.requestBody?.content['application/json']?.schema;
		const body = schema && this.value(schema, '');
		const headers: Record<string, string> = {};
		if (method !== 'GET' && r.chance(0.2)) {
			headers['x-client-edited-at'] = r.pick([
				`${this.day()}T10:00:00.000Z`,
				// Never a time at which one of the servers might be writing something itself.
				new Date(this.now + (r.int(40) - 30) * 3_600_000 - 1_800_000).toISOString(),
				'yesterday'
			]);
		}
		if (method !== 'GET' && r.chance(0.15)) headers['idempotency-key'] = `fuzz-${r.int(1e9)}`;
		const text = JSON.stringify(body);
		this.last = [
			r.chance(0.02) ? null : r.chance(0.05) ? this.other : this.user,
			method,
			path,
			{
				query,
				headers,
				...(text === undefined ? {} : { body }),
				// The admin routes answer web sessions only.
				as: r.chance(0.1) === pattern.startsWith('/api/admin/') ? 'bearer' : 'session',
				mask: ['access_token', 'refresh_token'],
				note: text?.slice(0, 1500)
			}
		];
		return this.last;
	}

	/** The arguments of one call of a tool; undefined to send none. */
	args(name: string, schema: Schema): unknown {
		const { r } = this;
		this.chaos = r.pick([0, 0, 0, 0.03, 0.15]);
		this.area = name.split('_').at(-1)!.replace(/s$/, '');
		if (r.chance(this.chaos / 3)) return r.chance(0.5) ? undefined : this.junk();
		return this.value(schema, '');
	}

	pick<T>(values: T[]) {
		return this.r.pick(values);
	}

	chance(p: number) {
		return this.r.chance(p);
	}

	/** Every id a tool answered with. */
	learnIds(data: unknown, ref: (path: string) => string, path: string[] = []) {
		if (!data || typeof data !== 'object' || this.made.length > 200) return;
		for (const [key, value] of Object.entries(data)) {
			if (key.includes('.')) continue;
			if (typeof value === 'object') this.learnIds(value, ref, [...path, key]);
			else if (/(^id|Id|Ids|^\d+)$/.test(key) && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(String(value)))
				this.made.push(ref([...path, key].join('.')));
		}
	}

	/** Ids of an answer that later requests can use. */
	learn(step: { json: unknown; status: number; ref: (path: string) => string }) {
		if (step.status >= 300 || !step.json || typeof step.json !== 'object') return;
		for (const [key, value] of Object.entries(step.json)) {
			const id = (value as { id?: unknown } | null)?.id;
			// A model id holds a slash and would turn a path into one no route has.
			if (typeof id === 'string' && !id.includes('/')) this.made.push(step.ref(`${key}.id`));
		}
	}
}

/** What changes something global, waits for outside services or answers with an archive. */
const SKIPPED =
	/^\w+ \/api\/(auth\/|admin\/|openfoodfacts\/|swiss-foods\/|foods\/enrichment|foods\/\{id\}\/enrich|(account|foods\/package)\/export)/;

/** The tools of the MCP server that wait for outside services. */
const OUTSIDE = /^search_(openfoodfacts|nutrient_database|swiss_food_database)$/;

const mcpSpec = (): [string, Schema][] => {
	const { paths }: Spec = JSON.parse(readFileSync(join(ROOT, 'docs/mcp-tools.json'), 'utf8'));
	return Object.entries(paths)
		.filter(([path]) => path.startsWith('/tools/'))
		.map(([path, methods]) => [
			path.slice('/tools/'.length),
			methods.post.requestBody?.content['application/json']?.schema ?? {
				type: 'object',
				properties: {}
			}
		]);
};

/** The tools the Go server has a handler for, as its registrations name them. */
const portedTools = () => {
	const dir = join(ROOT, 'backend/internal/mcp');
	const names = readdirSync(dir)
		.filter((file) => file.endsWith('.go') && !file.endsWith('_test.go'))
		.flatMap((file) => [...readFileSync(join(dir, file), 'utf8').matchAll(/Tool\{"(\w+)"/g)])
		.map((match) => match[1]);
	return new Set(names);
};

/**
 * `count` random connections of 40 tool calls each, on a diary of two months. The filter
 * is `mcp`, or `mcp:` and a pattern of the tool names to keep to.
 */
const mcpFuzz = (filter: string, count: number, seed: number) => {
	const names = filter.slice('mcp:'.length);
	const ported = portedTools();
	const tools = mcpSpec().filter(
		([name]) => ported.has(name) && (names ? parsePattern(names).test(name) : !OUTSIDE.test(name))
	);
	return Array.from({ length: tools.length > 0 ? count : 0 }, (_, n): Definition => {
		const own = seed + n * 7919;
		const run = async (t: Scenario) => {
			const [user, other] = [await t.user(), await t.user()];
			const sequence = new Sequence(own, user, other, t.now());
			const today = new Date(t.now()).toISOString().slice(0, 10);
			await diary(t, user, { seed: own, end: today, days: 60 });
			if (sequence.chance(0.5)) {
				await preferences(t, user, {
					time_zone: sequence.pick(['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kathmandu'])
				});
			}
			const client = mcp(t, user);
			await client.initialize();
			for (let i = 0; i < 40 && t.diffs.length === 0; i++) {
				const [name, schema] = sequence.pick(tools);
				const args = sequence.args(name, schema);
				const step = await client.call(name, args, {
					note: `${name} ${JSON.stringify(args)?.slice(0, 1500)}`
				});
				sequence.learnIds(step.data, step.ref);
			}
		};
		return { name: `mcp ${own}`, file: 'fuzz', run, anything: true };
	});
};

/** `count` random sequences of 25 requests for each area with a matching operation. */
export const fuzzScenarios = (filter: Pattern | undefined, count: number, seed: number) => {
	if (/^mcp($|:)/.test(filter?.source ?? '')) return mcpFuzz(filter!.source, count, seed);
	const areas = new Map<string, [string, string, Operation][]>();
	for (const [path, methods] of Object.entries(spec.paths)) {
		for (const [name, operation] of Object.entries(methods)) {
			if (GO_ONLY_PATH.test(path)) continue;
			const method = name.toUpperCase();
			const label = `${method} ${path}`;
			if (filter ? !filter.test(label) : SKIPPED.test(label)) continue;
			if (operation.requestBody && !operation.requestBody.content['application/json']) continue;
			const area = path.split('/')[2];
			areas.set(area, [...(areas.get(area) ?? []), [method, path, operation]]);
		}
	}
	const definitions: Definition[] = [];
	for (const [area, all] of areas) {
		for (let n = 0; n < count; n++) {
			const admin = area === 'admin';
			const drive = async (t: Scenario) => {
				const [user, other] = [await t.user({ admin }), await t.user()];
				const hints = admin ? await adminFuzz(t, [user, other]) : undefined;
				const sequence = new Sequence(seed + n * 7919, user, other, t.now(), hints);
				let operations = all;
				for (let i = 0; i < 25 && operations.length > 0 && t.diffs.length === 0; i++) {
					const [who, method, path, options] = sequence.next(operations);
					const step = await t.req(who, method, path, options);
					if (step.go.status === 501 && step.go.text.includes('not ported')) {
						t.diffs.length = 0;
						operations = operations.filter(
							([m, pattern]) =>
								m !== method || !new RegExp(`^${pattern.replace(/\{\w+\}/g, '[^/]+')}$`).test(path)
						);
						continue;
					}
					sequence.learn(step);
				}
			};
			const run = admin ? (t: Scenario) => withCleanGlobals(t, () => drive(t)) : drive;
			definitions.push({
				name: `${area} ${seed + n * 7919}`,
				file: 'fuzz',
				run,
				anything: true,
				...(admin ? { serial: true, profile: ADMIN_PROFILE } : {})
			});
		}
	}
	return definitions;
};
