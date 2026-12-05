/**
 * tests/fixtures/sync/sync-requests.json holds what the clients send for the entry and
 * food writes they sync; each client test encodes its own models into it. Here every
 * body must pass the request schema the server documents for that operation, keep every
 * key the client sent (nothing the server silently ignores), and keep explicit nulls,
 * which a PATCH uses to clear a field.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { ZodType } from 'zod';
import { apiPaths } from '../../src/lib/server/openapi';

type RequestCase = {
	name: string;
	operation: string;
	path?: Record<string, string>;
	body: Record<string, unknown> | null;
};

const fixture: { cases: RequestCase[] } = JSON.parse(
	readFileSync(resolve(__dirname, '../fixtures/sync/sync-requests.json'), 'utf-8')
);

type Operation = {
	requestBody?: { content?: Record<string, { schema?: ZodType }> };
};

function operation(name: string): { method: string; path: string; op: Operation } {
	const [method, path] = name.split(' ');
	const paths = apiPaths as unknown as Record<string, Record<string, Operation>>;
	const op = paths[path]?.[method.toLowerCase()];
	if (!op) throw new Error(`${name} is not documented in src/lib/server/openapi.ts`);
	return { method, path, op };
}

describe('sync request fixtures', () => {
	test('cover create, update and delete of entries and foods', () => {
		expect(new Set(fixture.cases.map((c) => c.operation))).toEqual(
			new Set([
				'POST /api/entries',
				'PATCH /api/entries/{id}',
				'DELETE /api/entries/{id}',
				'POST /api/foods',
				'PATCH /api/foods/{id}',
				'DELETE /api/foods/{id}'
			])
		);
	});

	test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
		const { method, path, op } = operation(c.operation);
		for (const name of path.match(/\{(\w+)\}/g) ?? []) {
			expect(c.path?.[name.slice(1, -1)]).toMatch(/^[0-9a-f-]{36}$/);
		}
		if (method === 'DELETE') {
			expect(c.body).toBeNull();
			return;
		}
		const schema = op.requestBody?.content?.['application/json']?.schema;
		if (!schema) throw new Error(`${c.operation} documents no JSON request body`);
		const result = schema.safeParse(c.body);
		expect(result.error?.issues ?? []).toEqual([]);
		const parsed = result.data as Record<string, unknown>;
		for (const [key, value] of Object.entries(c.body!)) {
			expect(parsed, `${key} is read by the server`).toHaveProperty(key);
			if (value === null) expect(parsed[key]).toBeNull();
		}
		if ('mealType' in c.body!) expect(parsed.mealType).toBe(c.body!.mealType);
	});
});
