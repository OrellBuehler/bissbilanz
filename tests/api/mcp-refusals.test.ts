import { beforeEach, describe, expect, test, vi } from 'vitest';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';

const mocks = vi.hoisted(() => ({
	annotateRequestSpan: vi.fn(),
	validateAccessToken: vi.fn()
}));

vi.mock('$lib/server/request-telemetry', () => ({
	annotateRequestSpan: mocks.annotateRequestSpan
}));
vi.mock('$lib/server/env', () => ({ config: { app: { url: 'http://localhost:5173' } } }));
vi.mock('$lib/server/oauth', () => ({ validateAccessToken: mocks.validateAccessToken }));
vi.mock('$lib/server/mcp/server', async () => {
	const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
	return { createMcpServer: () => new McpServer({ name: 'test', version: '1.0.0' }) };
});
vi.mock('$lib/server/rate-limit', () => ({ rateLimitMcp: () => {} }));

const { POST, GET, DELETE } = await import('../../src/routes/api/mcp/+server');

type Handler = typeof POST;

const URL_MCP = 'http://localhost:5173/api/mcp';

function call(
	handler: Handler,
	options: { body?: unknown; rawBody?: string; headers?: Record<string, string> } = {}
) {
	const method = handler === POST ? 'POST' : handler === GET ? 'GET' : 'DELETE';
	const body = options.rawBody ?? (options.body ? JSON.stringify(options.body) : undefined);
	return handler({
		request: new Request(URL_MCP, {
			method,
			headers: {
				authorization: 'Bearer token',
				accept: 'application/json, text/event-stream',
				...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
				...options.headers
			},
			body: method === 'POST' ? body : undefined
		}),
		url: new URL(URL_MCP)
	} as unknown as Parameters<Handler>[0]);
}

const initialize = {
	jsonrpc: '2.0',
	id: 1,
	method: 'initialize',
	params: {
		protocolVersion: '2025-03-26',
		capabilities: {},
		clientInfo: { name: 'test', version: '1.0.0' }
	}
};

const noted = () => mocks.annotateRequestSpan.mock.calls.map(([attributes]) => attributes);

async function openSession(): Promise<string> {
	const response = await call(POST, { body: initialize });
	expect(response.status).toBe(200);
	await response.body?.cancel();
	const sessionId = response.headers.get('mcp-session-id');
	if (!sessionId) throw new Error('the transport opened no session');
	return sessionId;
}

describe('refused MCP requests say why on their span', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.validateAccessToken.mockResolvedValue({
			userId: 'user-1',
			clientId: 'client-1',
			scopes: ['mcp:access']
		});
	});

	test('opening a session reads the body without cloning the request', async () => {
		const clone = vi.spyOn(Request.prototype, 'clone');
		await openSession();
		expect(clone).not.toHaveBeenCalled();
		clone.mockRestore();
	});

	test('an accepted request notes nothing', async () => {
		await openSession();
		expect(noted()).toEqual([]);
	});

	test('a missing or refused token', async () => {
		mocks.validateAccessToken.mockResolvedValue(undefined);

		for (const handler of [POST, GET, DELETE]) {
			mocks.annotateRequestSpan.mockClear();
			const response = await call(handler, { body: initialize });
			expect(response.status).toBe(401);
			expect(noted()).toEqual([{ 'mcp.refusal': 'not_signed_in' }]);
		}
	});

	test('a request before initialization names the methods it sent', async () => {
		const response = await call(POST, {
			body: [
				{ jsonrpc: '2.0', id: 1, method: 'tools/list' },
				{ jsonrpc: '2.0', id: 2, method: 'tools/list' },
				{ jsonrpc: '2.0', id: 3, result: {} }
			]
		});

		expect(response.status).toBe(400);
		expect(noted()).toEqual([
			{ 'mcp.refusal': 'initialization_required', 'mcp.method': 'tools/list,none' }
		]);
	});

	test('a method name is cut to a bounded length', async () => {
		await call(POST, { body: { jsonrpc: '2.0', id: 1, method: 'x'.repeat(500) } });

		expect(noted()[0]['mcp.method']).toHaveLength(120);
	});

	test('a body that is not JSON', async () => {
		const response = await call(POST, { rawBody: '{' });

		expect(response.status).toBe(400);
		expect(noted()).toEqual([{ 'mcp.refusal': 'parse_error' }]);
	});

	test('a session the server does not hold', async () => {
		for (const handler of [POST, GET, DELETE]) {
			mocks.annotateRequestSpan.mockClear();
			const response = await call(handler, {
				body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
				headers: { 'mcp-session-id': 'gone' }
			});
			expect(response.status).toBe(404);
			expect(noted()).toEqual([{ 'mcp.refusal': 'connection_not_found' }]);
		}
	});

	test('a stream or a close without a session id', async () => {
		for (const handler of [GET, DELETE]) {
			mocks.annotateRequestSpan.mockClear();
			const response = await call(handler);
			expect(response.status).toBe(400);
			expect(noted()).toEqual([{ 'mcp.refusal': 'missing_connection_id' }]);
		}
	});

	test('a refusal by the transport carries its message', async () => {
		const sessionId = await openSession();

		const response = await call(POST, {
			body: initialize,
			headers: { 'mcp-session-id': sessionId }
		});

		expect(response.status).toBe(400);
		expect(noted()).toEqual([
			{
				'mcp.refusal': 'transport',
				'mcp.refusal.message': 'Invalid Request: Server already initialized'
			}
		]);
		expect((await response.json()).error.message).toBe(
			'Invalid Request: Server already initialized'
		);
	});

	test('a refusal without a JSON body falls back to the status', async () => {
		const sessionId = await openSession();
		vi.spyOn(
			WebStandardStreamableHTTPServerTransport.prototype,
			'handleRequest'
		).mockResolvedValueOnce(new Response('Bad gateway', { status: 502 }));

		const response = await call(POST, {
			body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
			headers: { 'mcp-session-id': sessionId }
		});

		expect(response.status).toBe(502);
		expect(await response.text()).toBe('Bad gateway');
		expect(noted()).toEqual([{ 'mcp.refusal': 'transport', 'mcp.refusal.message': 'HTTP 502' }]);
	});
});
