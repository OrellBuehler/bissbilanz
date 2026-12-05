import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Schema = Record<string, any>;
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const spec = JSON.parse(readFileSync(resolve(process.cwd(), 'docs/openapi.json'), 'utf-8'));
const components: Record<string, Schema> = spec.components.schemas;

export const FUTURE_FIELD = 'zzFutureField';
export const FUTURE_FIELD_VALUE = { addedIn: '9.9.9', nested: [1, 'two', null, { deep: true }] };
export const FUTURE_MAP_KEY = 'zzFutureKey';
export const FUTURE_ENUM_VALUE = 'zz_future_value';

export const componentSchema = (name: string): Schema => {
	const schema = components[name];
	if (!schema) throw new Error(`docs/openapi.json has no component ${name}`);
	return schema;
};

function deref(schema: Schema | undefined): Schema {
	let current = schema ?? {};
	while (current.$ref) current = components[String(current.$ref).split('/').pop()!] ?? {};
	return current;
}

function branches(schema: Schema | undefined): Schema[] {
	const s = deref(schema);
	const alternatives = s.anyOf ?? s.oneOf;
	return alternatives ? alternatives.flatMap(branches) : [s];
}

function kind(value: Json): string {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	return typeof value;
}

function accepts(schema: Schema, value: Json): boolean {
	if (schema.type === undefined) return true;
	const types: string[] = Array.isArray(schema.type) ? schema.type : [schema.type];
	const k = kind(value);
	return types.includes(k) || (k === 'number' && types.includes('integer'));
}

const branchFor = (schema: Schema | undefined, value: Json) =>
	branches(schema).find((b) => accepts(b, value));

const isMap = (schema: Schema) =>
	!schema.properties &&
	typeof schema.additionalProperties === 'object' &&
	Object.keys(schema.additionalProperties).length > 0;

const child = (path: string, key: string) => (path ? `${path}.${key}` : key);

/** Paths (`entries[].supplementId`) of keys the server sends that the spec does not declare. */
export function undocumentedPaths(value: Json, schema: Schema, path = '', out = new Set<string>()) {
	const b = branchFor(schema, value);
	if (!b || value === null || typeof value !== 'object') return out;
	if (Array.isArray(value)) {
		for (const item of value) undocumentedPaths(item, b.items, `${path}[]`, out);
	} else if (b.properties) {
		for (const [key, item] of Object.entries(value)) {
			if (key in b.properties) undocumentedPaths(item, b.properties[key], child(path, key), out);
			else out.add(child(path, key));
		}
	}
	return out;
}

/**
 * What a later server may send without breaking the contract: a new key on every object,
 * a new key in open maps, and a new value in every `x-extensible-enum` field.
 */
export function withFutureFields(value: Json, schema: Schema): Json {
	const b = branchFor(schema, value);
	if (!b || value === null) return value;
	if (typeof value === 'string') return b['x-extensible-enum'] ? FUTURE_ENUM_VALUE : value;
	if (Array.isArray(value)) return value.map((item) => withFutureFields(item, b.items));
	if (typeof value !== 'object') return value;
	if (b.properties) {
		const out: Record<string, Json> = {};
		for (const [key, item] of Object.entries(value)) {
			out[key] = key in b.properties ? withFutureFields(item, b.properties[key]) : item;
		}
		out[FUTURE_FIELD] = FUTURE_FIELD_VALUE;
		return out;
	}
	if (isMap(b)) {
		const out: Record<string, Json> = {};
		for (const [key, item] of Object.entries(value)) {
			out[key] = withFutureFields(item, b.additionalProperties);
		}
		const valueType = deref(b.additionalProperties).type;
		if (valueType === 'number' || valueType === 'integer') out[FUTURE_MAP_KEY] = 1;
		return out;
	}
	return value;
}

/** The same payload with every key the spec does not mark `required` left out. */
export function withoutOptionalFields(value: Json, schema: Schema): Json {
	const b = branchFor(schema, value);
	if (!b || value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map((item) => withoutOptionalFields(item, b.items));
	if (b.properties) {
		const required = new Set<string>(b.required ?? []);
		const out: Record<string, Json> = {};
		for (const [key, item] of Object.entries(value)) {
			if (required.has(key)) out[key] = withoutOptionalFields(item, b.properties[key]);
		}
		return out;
	}
	if (isMap(b)) {
		const out: Record<string, Json> = {};
		for (const [key, item] of Object.entries(value)) {
			out[key] = withoutOptionalFields(item, b.additionalProperties);
		}
		return out;
	}
	return value;
}
