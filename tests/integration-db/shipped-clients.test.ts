import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { foodEntries, recipes, supplements, users } from '$lib/server/schema';
import { DAY, ids, seedSyncWorld } from './sync-fixtures-seed';
import shipped from '../fixtures/shipped/writes.json';

type Row = Record<string, unknown>;
type Write = { operation: string; path?: Record<string, string>; body: unknown };
type Case = Write & { name: string; client: string; before?: Write[]; changes: Row };

const DB_NAME = 'test_shipped_clients';
let dbUrl: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async (importOriginal) => ({
		...(await importOriginal<typeof import('$lib/server/db')>()),
		getDB: () => db
	}));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	for (const table of [foodEntries, supplements, recipes, users]) await db.delete(table);
	await seedSyncWorld(db);
});

async function send(operation: string, params: Record<string, string> = {}, body?: unknown) {
	const [method, target] = operation.split(' ');
	const [path, query = ''] = target.split('?');
	const concrete = path.replace(/\{(\w+)\}/g, (_, key: string) => params[key]);
	const url = new URL(`http://localhost${concrete}?${query}`);
	const route = path.replace(/\{(\w+)\}/g, '[$1]');
	const handlers = await import(resolve(process.cwd(), `src/routes${route}/+server.ts`));
	const response: Response = await handlers[method]({
		request: new Request(url, {
			method,
			headers: { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		}),
		url,
		params,
		locals: { user: { id: ids.user } }
	} as unknown as RequestEvent);
	const text = await response.text();
	expect(response.status, `${operation}: ${text}`).toBeLessThan(300);
	return text ? JSON.parse(text) : null;
}

const byId = (rows: Row[], id: string) => rows.find((row) => row.id === id)!;

const READ: Record<string, (id: string) => Promise<Row>> = {
	supplements: async (id) =>
		byId((await send('GET /api/supplements?all=true')).supplements as Row[], id),
	recipes: async (id) => (await send('GET /api/recipes/{id}', { id })).recipe,
	foods: async (id) => (await send('GET /api/foods/{id}', { id })).food,
	sleep: async (id) => byId((await send('GET /api/sleep')).entries as Row[], id),
	preferences: async () => (await send('GET /api/preferences')).preferences,
	goals: async () => (await send('GET /api/goals')).goals,
	'day-properties': async () => (await send(`GET /api/day-properties?date=${DAY}`)).properties
};

/** Stamped by the server on every write. */
const STAMPS = ['updatedAt', 'serverModifiedAt'];

/** The rows of a list that a write replaces as a whole get new ids. */
const stable = (value: unknown, nested = false): unknown => {
	if (Array.isArray(value)) return value.map((item) => stable(item, true));
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => !STAMPS.includes(key) && !(nested && key === 'id'))
			.map(([key, item]) => [key, stable(item)])
	);
};

describe('writes of shipped app builds', () => {
	it.each((shipped.cases as Case[]).map((c) => [`${c.name} (${c.client})`, c] as const))(
		'%s keeps what the build does not know',
		async (_, { operation, path, body, before = [], changes }) => {
			const resource = operation.split('/')[2];
			const read = () => READ[resource](path?.id ?? '');
			for (const write of before) await send(write.operation, write.path, write.body);
			const stored = await read();
			expect(stored).toBeTruthy();

			await send(operation, path, body);

			expect(stable(await read())).toEqual(stable({ ...stored, ...changes }));
		}
	);
});
