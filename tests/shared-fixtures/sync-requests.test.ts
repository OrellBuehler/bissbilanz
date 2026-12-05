/**
 * The web side of tests/fixtures/sync/sync-requests.json: every entry and food write goes
 * through the real service, online (the body handed to the API client) and offline (the
 * body the queue stores and replays), and must send what the fixture says. A PATCH has to
 * carry every fixture key with its value, an explicit null included, since an absent key
 * keeps the stored value; for a POST, absent and null mean the same.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';

type Sent = { method: string; path: string; params: unknown; body: unknown };

const h = vi.hoisted(() => ({ sent: [] as Sent[], reported: [] as unknown[] }));

vi.mock('@sentry/sveltekit', () => ({
	captureException: (err: unknown) => {
		h.reported.push(err);
	},
	captureMessage: (message: string) => {
		h.reported.push(message);
	},
	addBreadcrumb: () => {}
}));

const record =
	(method: string) => async (path: string, opts?: { params?: unknown; body?: unknown }) => {
		h.sent.push({
			method,
			path,
			params: opts?.params,
			body: opts?.body === undefined ? undefined : JSON.parse(JSON.stringify(opts.body))
		});
		const reply = serverReply(`${method} ${path}`);
		return {
			data: reply.body ?? undefined,
			response: new Response(reply.body ? JSON.stringify(reply.body) : null, {
				status: reply.status
			})
		};
	};

/** The server's own answer to the operation, from the generated response fixtures. */
function serverReply(operation: string): { status: number; body: unknown } {
	const [method, template] = operation.split(' ');
	const file = `sync-response-${method.toLowerCase()}-${template
		.slice(1)
		.replace(/[{}]/g, '')
		.replaceAll('/', '-')}.json`;
	const generated = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/sync', file), 'utf-8'));
	return generated.cases[0];
}

vi.mock('$lib/api/client', () => ({
	api: {
		GET: async () => ({ data: undefined, response: new Response(null, { status: 404 }) }),
		POST: record('POST'),
		PUT: record('PUT'),
		PATCH: record('PATCH'),
		DELETE: record('DELETE')
	}
}));

const { db } = await import('$lib/db');
const { entryService } = await import('$lib/services/entry-service.svelte');
const { foodService } = await import('$lib/services/food-service.svelte');

type RequestCase = {
	name: string;
	operation: string;
	path?: Record<string, string>;
	body: Record<string, any> | null;
	divergences?: { platform: string; reason: string }[];
};

const fixture: { cases: RequestCase[] } = JSON.parse(
	readFileSync(resolve(__dirname, '../fixtures/sync/sync-requests.json'), 'utf-8')
);

async function send(c: RequestCase) {
	const id = c.path?.id ?? '';
	switch (c.operation) {
		case 'POST /api/entries':
			return entryService.create(c.body as Parameters<typeof entryService.create>[0]);
		case 'PATCH /api/entries/{id}':
			return entryService.update(id, c.body!);
		case 'DELETE /api/entries/{id}':
			return entryService.delete(id);
		case 'POST /api/foods':
			return foodService.create(c.body as Parameters<typeof foodService.create>[0]);
		case 'PATCH /api/foods/{id}':
			return foodService.update(id, c.body!);
		case 'DELETE /api/foods/{id}':
			return foodService.delete(id);
		default:
			throw new Error(`no web writer for ${c.operation}`);
	}
}

/** Mismatches between what the client sent and the fixture body under the case's semantics. */
function mismatches(
	sent: Record<string, unknown>,
	expected: Record<string, unknown>,
	patch: boolean
) {
	const out: string[] = [];
	for (const [key, value] of Object.entries(expected)) {
		if (patch && value === null && !(key in sent)) out.push(`${key}: left out instead of null`);
		else if ((sent[key] ?? null) !== value && JSON.stringify(sent[key]) !== JSON.stringify(value)) {
			out.push(`${key}: sent ${JSON.stringify(sent[key])}, expected ${JSON.stringify(value)}`);
		}
	}
	for (const [key, value] of Object.entries(sent)) {
		if (!(key in expected) && value !== null && value !== undefined) {
			out.push(`${key}: sent ${JSON.stringify(value)}, the fixture does not`);
		}
	}
	return out;
}

beforeEach(async () => {
	h.sent.length = 0;
	h.reported.length = 0;
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('web requests match sync-requests.json', () => {
	test('no case records a web divergence', () => {
		expect(fixture.cases.filter((c) => c.divergences?.some((d) => d.platform === 'web'))).toEqual(
			[]
		);
	});

	test.each(fixture.cases.map((c) => [c.name, c] as const))('%s online', async (_, c) => {
		vi.stubGlobal('navigator', { onLine: true });
		await send(c);
		const [method, path] = c.operation.split(' ');
		const request = h.sent.find((s) => s.method === method && s.path === path);
		expect(request, `${c.operation} was sent`).toBeDefined();
		expect(h.reported).toEqual([]);
		if (c.path) expect(request!.params).toEqual({ path: c.path });
		if (c.body) {
			expect(
				mismatches(request!.body as Record<string, unknown>, c.body, method === 'PATCH')
			).toEqual([]);
		}
	});

	test.each(fixture.cases.map((c) => [c.name, c] as const))('%s queued offline', async (_, c) => {
		vi.stubGlobal('navigator', { onLine: false });
		await send(c);
		const [method, template] = c.operation.split(' ');
		const url = template.replace('{id}', c.path?.id ?? '');
		const queued = await db.syncQueue.toArray();
		expect(queued.map((q) => `${q.method} ${q.url}`)).toEqual([`${method} ${url}`]);
		if (c.body) {
			expect(mismatches(JSON.parse(queued[0].body), c.body, method === 'PATCH')).toEqual([]);
		}
	});
});
