import type { Schema } from './zod-load';

type Fn = (...args: never[]) => unknown;

/** Turns Zod schemas into the representation backend/internal/zod interprets. */
export const functions = new Map<Fn, string>();
const names = new Set<string>();

function fn(f: Fn, path: string) {
	let name = functions.get(f);
	if (!name) {
		name = path;
		for (let i = 2; names.has(name); i++) name = `${path}~${i}`;
		names.add(name);
		functions.set(f, name);
	}
	return { fn: name, src: new Bun.CryptoHasher('sha256').update(f.toString()).digest('hex') };
}

function message(error: unknown): string | undefined {
	if (!error) return undefined;
	const call = error as (issue: unknown) => unknown;
	const a = call({ code: 'invalid_type', input: undefined });
	const b = call({ code: 'too_big', input: 'other' });
	const text = (value: unknown) =>
		typeof value === 'string' ? value : (value as { message?: string } | undefined)?.message;
	if (text(a) !== text(b)) throw new Error(`error map is not constant: ${call}`);
	return text(a);
}

const plain = (value: unknown, path: string) => {
	const text = JSON.stringify(value);
	if (text === undefined || !Bun.deepEquals(JSON.parse(text), value)) {
		throw new Error(`${path}: value is not JSON: ${String(value)}`);
	}
	return value;
};

function check(c: any, path: string): Record<string, unknown> | null {
	const def = c._zod.def;
	const base = {
		error: message(def.error),
		abort: def.abort ? true : undefined
	};
	if (def.when && !['max_length', 'min_length', 'length_equals'].includes(def.check)) {
		throw new Error(`${path}: unsupported when on ${def.check}`);
	}
	switch (def.check) {
		case 'describe':
		case 'meta':
			return null;
		case 'max_length':
			return { c: def.check, value: def.maximum, ...base };
		case 'min_length':
			return { c: def.check, value: def.minimum, ...base };
		case 'length_equals':
			return { c: def.check, value: def.length, ...base };
		case 'less_than':
		case 'greater_than':
			if (typeof def.value !== 'number') throw new Error(`${path}: non-number bound`);
			return { c: def.check, value: def.value, inclusive: def.inclusive, ...base };
		case 'multiple_of':
			return { c: def.check, value: def.value, ...base };
		case 'number_format':
			return { c: def.check, format: def.format, ...base };
		case 'string_format': {
			const known = ['regex', 'uuid', 'guid', 'date', 'datetime', 'url', 'email'];
			if (!known.includes(def.format)) throw new Error(`${path}: format ${def.format}`);
			if (def.format === 'url') {
				if (def.normalize || def.hostname || def.protocol) throw new Error(`${path}: url options`);
				return { c: def.check, format: def.format, ...base };
			}
			return {
				c: def.check,
				format: def.format,
				source: def.pattern.source,
				flags: def.pattern.flags,
				...base
			};
		}
		case 'overwrite': {
			const source = def.tx.toString().replace(/\s/g, '');
			if (source === '(input)=>input.trim()') return { c: 'trim' };
			if (source === '(input)=>input.toLowerCase()') return { c: 'lowercase' };
			throw new Error(`${path}: overwrite ${source}`);
		}
		case 'custom':
			if (c._zod.userFn)
				return { c: 'super', ...fn(c._zod.userFn, `${path}.superRefine`), ...base };
			if (def.type !== 'custom') throw new Error(`${path}: unknown custom check`);
			return { c: 'refine', ...fn(def.fn, `${path}.refine`), path: def.path, ...base };
		default:
			throw new Error(`${path}: unsupported check ${def.check}`);
	}
}

export function node(schema: Schema, path: string): Record<string, unknown> {
	const def = schema._zod.def;
	const own = schema._zod.traits.has('$ZodCheck') ? [schema] : [];
	const checks = [...own, ...(def.checks ?? [])]
		.map((c, i) => check(c, checks_path(path, i)))
		.filter((c) => c !== null);
	const result: Record<string, unknown> = {
		t: def.type,
		error: message(def.error),
		coerce: def.coerce ? true : undefined,
		checks: checks.length ? checks : undefined
	};
	switch (def.type) {
		case 'string':
		case 'number':
		case 'boolean':
		case 'unknown':
		case 'any':
		case 'never':
			break;
		case 'object':
			result.shape = Object.entries(def.shape).map(([key, value]) => [
				key,
				node(value as Schema, `${path}.${key}`)
			]);
			if (def.catchall) result.catchall = node(def.catchall, `${path}.*`);
			break;
		case 'array':
			result.element = node(def.element, `${path}[]`);
			break;
		case 'enum':
			result.values = Object.values(def.entries);
			break;
		case 'literal':
			result.values = plain(def.values, path);
			break;
		case 'union':
			if (def.inclusive === false && !def.discriminator) throw new Error(`${path}: xor`);
			result.options = def.options.map((o: Schema, i: number) => node(o, `${path}|${i}`));
			if (def.discriminator) {
				result.discriminator = def.discriminator;
				result.tags = def.options.map((o: Schema) => [...o._zod.propValues[def.discriminator]]);
			}
			break;
		case 'record':
			if (def.keyType._zod.values || def.mode) throw new Error(`${path}: record mode`);
			result.key = node(def.keyType, `${path}.<key>`);
			result.value = node(def.valueType, `${path}.<value>`);
			break;
		case 'optional':
		case 'nullable':
			result.inner = node(def.innerType, path);
			break;
		case 'default':
		case 'prefault':
			result.inner = node(def.innerType, path);
			result.default = plain(def.defaultValue, path);
			break;
		case 'pipe':
			if (def.reverseTransform) return stringbool(schema, result, path);
			if (def.transform) throw new Error(`${path}: codec`);
			result.in = node(def.in, path);
			result.out = node(def.out, path);
			break;
		case 'transform':
			Object.assign(result, fn(def.transform, `${path}.transform`));
			break;
		default:
			throw new Error(`${path}: unsupported type ${def.type}`);
	}
	return result;
}

const checks_path = (path: string, i: number) => (i ? `${path}#${i}` : path);

function stringbool(schema: Schema, result: Record<string, unknown>, path: string) {
	const probe = (schema as any).safeParse('\u0000');
	const issue = probe.error.issues[0];
	if (issue.expected !== 'stringbool') throw new Error(`${path}: unknown codec`);
	const values = issue.values as string[];
	const truthy = values.filter((v) => (schema as any).parse(v) === true);
	result.t = 'stringbool';
	result.truthy = truthy;
	result.falsy = values.filter((v) => !truthy.includes(v));
	if ((schema as any).parse(truthy[0].toUpperCase()) !== true) throw new Error(`${path}: case`);
	return result;
}
