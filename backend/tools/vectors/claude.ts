// Run from the repository root, with the PostgreSQL of the comparison runs up
// (or PARITY_DATABASE_URL pointing at one):
//   bun backend/tools/vectors/claude.ts
//
// The calls go through the real SDK to a small TCP server, so that requests,
// broken answers and the rows they leave behind are those of the original.
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { write } from './lib';

const ADMIN_URL =
	process.env.PARITY_DATABASE_URL ?? 'postgres://parity:parity@localhost:55432/parity';
const DATABASE = `claude_vectors_${process.pid}`;
const ROOT = join(import.meta.dir, '../../..');

const ENV = {
	ANTHROPIC_API_KEY: 'sk-ant-vectors',
	OPENROUTER_API_KEY: 'sk-or-vectors',
	CLAUDE_MODEL: 'claude-opus-5-5',
	CLAUDE_EFFORT: 'medium',
	CLAUDE_GLOBAL_MONTHLY_BUDGET_USD: '100',
	ANTHROPIC_CUSTOM_HEADERS: 'x-custom: one\nno colon\n x-other :two: three ',
	CLAUDE_DEFAULT_USER_BUDGET_USD: '10'
};
for (const key of Object.keys(process.env)) {
	if (/^(ANTHROPIC|CLAUDE|OPENROUTER)_/.test(key)) delete process.env[key];
}
Object.assign(process.env, ENV, {
	DATABASE_URL: ADMIN_URL.replace(/\/[^/]*$/, `/${DATABASE}`),
	SESSION_SECRET: 'vectors-session-secret-0123456789abcdef'
});

type Reply = {
	status?: number;
	headers?: Record<string, string>;
	body?: string;
	/** Sent chunked, one by one. */
	chunks?: string[];
	/** Close before the end of the chunked body. */
	cut?: boolean;
	/** Keep the connection open without an end. */
	hang?: boolean;
	/** Close without an answer. */
	drop?: boolean;
};

type Request = { method: string; path: string; headers: [string, string][]; body: string };

let replies: Reply[] = [];
let requests: Request[] = [];
const IGNORED = /^(host|connection|content-length|accept-encoding|user-agent|x-stainless-.*)$/;

const server = Bun.listen<{ data: Buffer; done: boolean }>({
	hostname: '127.0.0.1',
	port: 0,
	socket: {
		open(socket) {
			socket.data = { data: Buffer.alloc(0), done: false };
		},
		data(socket, chunk) {
			if (socket.data.done) return;
			socket.data.data = Buffer.concat([socket.data.data, chunk]);
			const end = socket.data.data.indexOf('\r\n\r\n');
			if (end < 0) return;
			const [first, ...lines] = socket.data.data.subarray(0, end).toString().split('\r\n');
			const headers = lines.map((line): [string, string] => {
				const colon = line.indexOf(':');
				return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
			});
			const length = Number(headers.find(([name]) => name === 'content-length')?.[1] ?? 0);
			const body = socket.data.data.subarray(end + 4);
			if (body.length < length) return;
			socket.data.done = true;
			const [method, path] = first!.split(' ');
			requests.push({
				method: method!,
				path: path!,
				headers: headers.filter(([name]) => !IGNORED.test(name)).sort(),
				body: body.toString()
			});
			void answer(socket, replies.shift() ?? { status: 503, body: 'no reply left' });
		}
	}
});

async function answer(socket: { write: (data: string) => number; end: () => void }, reply: Reply) {
	if (reply.drop) return socket.end();
	const headers = Object.entries({ ...reply.headers, connection: 'close' });
	const head = (extra: string) =>
		`HTTP/1.1 ${reply.status ?? 200} X\r\n${headers.map(([k, v]) => `${k}: ${v}\r\n`).join('')}${extra}\r\n\r\n`;
	if (!reply.chunks) {
		socket.write(
			head(`content-length: ${Buffer.byteLength(reply.body ?? '')}`) + (reply.body ?? '')
		);
		return socket.end();
	}
	socket.write(head('transfer-encoding: chunked'));
	for (const chunk of reply.chunks) {
		await Bun.sleep(2);
		socket.write(`${Buffer.byteLength(chunk).toString(16)}\r\n${chunk}\r\n`);
	}
	if (reply.hang) return;
	await Bun.sleep(5);
	if (!reply.cut) socket.write('0\r\n\r\n');
	socket.end();
}

const realFetch = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request_, init?: RequestInit) =>
	realFetch(
		String(input).replace(/^https:\/\/[^/]+/, `http://127.0.0.1:${server.port}`),
		init
	)) as typeof fetch;
type Request_ = globalThis.Request;

const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
await admin.unsafe(`CREATE DATABASE "${DATABASE}"`);
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
await migrate(drizzle(sql), { migrationsFolder: join(ROOT, 'drizzle') });

const call = await import('../../../src/lib/server/claude/call');
const errors = await import('../../../src/lib/server/claude/errors');
const budget = await import('../../../src/lib/server/claude/budget');
const capability = await import('../../../src/lib/server/claude/capability');
const catalog = await import('../../../src/lib/server/claude/catalog');
const cache = await import('../../../src/lib/server/claude/catalog-cache');
const models = await import('../../../src/lib/server/claude/models');
const pricing = await import('../../../src/lib/server/claude/pricing');
const signals = await import('../../../src/lib/server/claude/api-signals');
const fallback = await import('../../../src/lib/server/claude/fallback');
const guidance = await import('../../../src/lib/server/claude/food-guidance');
const openrouter = await import('../../../src/lib/server/claude/openrouter');
const assistant = await import('../../../src/lib/server/claude/assistant-options');
const usage = await import('../../../src/lib/server/claude/usage');
const { partialParse } = await import(
	join(ROOT, 'node_modules/@anthropic-ai/sdk/_vendor/partial-json-parser/parser.mjs')
);

/** What a function answers, or how it fails, as both sides spell it. */
const failure = (error: unknown) => {
	if (error instanceof errors.ClaudeApiError) {
		return {
			class: 'api',
			kind: error.kind,
			status: error.status ?? null,
			requestId: error.requestId ?? null,
			retryable: error.retryable,
			topic: error.topic ?? null,
			retryAfterMs: error.retryAfterMs ?? null,
			detail: error.detail ?? null,
			message: error.message
		};
	}
	if (error instanceof errors.ClaudeGateError) {
		return { class: 'gate', code: error.code, requiredUsd: error.requiredUsd ?? null };
	}
	if (error instanceof errors.ClaudeAbortedError) return { class: 'aborted' };
	if (error instanceof errors.ClaudeProcessorChangedError) return { class: 'processor' };
	return { class: 'other' };
};
const outcome = async (run: () => unknown) => {
	try {
		return { ok: (await run()) ?? null };
	} catch (error) {
		return { error: failure(error) };
	}
};

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const TASK = '00000000-0000-4000-8000-0000000000aa';

const users = [`INSERT INTO users (id, infomaniak_sub) VALUES ('${U1}', 'one'), ('${U2}', 'two')`];
const enabled = `INSERT INTO app_settings (key, value) VALUES ('claude_enabled', 'true')`;
const access = (columns = '', values = '', user = U1) =>
	`INSERT INTO claude_access (user_id, enabled${columns}) VALUES ('${user}', true${values})`;
const model = (slug: string, extra: Record<string, string> = {}) => {
	const row: Record<string, string> = {
		id: `'openrouter:${slug}'`,
		provider: `'openrouter'`,
		provider_model: `'${slug}'`,
		label: `'${slug.toUpperCase()}'`,
		input_usd_per_mtok: '1.1',
		output_usd_per_mtok: '2.2',
		cache_read_usd_per_mtok: '0.3',
		cache_write_usd_per_mtok: '1.375',
		context_length: '200000',
		max_output_tokens: '4000',
		supports_tools: 'true',
		supports_images: 'true',
		supports_reasoning: 'true',
		...extra
	};
	return `INSERT INTO ai_models (${Object.keys(row)}) VALUES (${Object.values(row)})`;
};
const ready = [
	...users,
	enabled,
	access(),
	model('acme/one'),
	model('acme/blind', {
		supports_images: 'false',
		supports_reasoning: 'false',
		max_output_tokens: 'null',
		long_prompt_above_tokens: '100',
		long_input_usd_per_mtok: '7',
		long_output_usd_per_mtok: '9',
		long_cache_read_usd_per_mtok: '1',
		long_cache_write_usd_per_mtok: '8'
	}),
	model('acme/off', { enabled: 'false' })
];

async function reset(setup: string[]) {
	await sql.unsafe(
		`TRUNCATE users, claude_usage, claude_access, app_settings, ai_models, user_preferences, ai_tasks CASCADE`
	);
	for (const statement of setup) await sql.unsafe(statement);
	cache.replaceCatalog([]);
	catalog.invalidateModelCatalog();
	fallback.resetPausesForTests();
}

const rows = async () =>
	(
		await sql.unsafe(`
		SELECT json_build_object('user', user_id, 'feature', feature, 'model', model, 'status', status,
			'tokens', json_build_array(input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens),
			'reserved', reserved_usd::text, 'cost', cost_usd::text, 'error', error_code, 'request', request_id,
			'task', ai_task_id, 'conversation', chat_conversation_id, 'settled', settled_at IS NOT NULL) AS row
		FROM claude_usage ORDER BY created_at, id`)
	).map((r) => r.row);

type CallCase = {
	name: string;
	setup?: string[];
	options?: Partial<{
		userId: string;
		feature: string;
		model: string;
		aiTaskId: string;
		imageCount: number;
		maxTokens: number;
		params: Record<string, unknown>;
	}>;
	stream?: { idleMs?: number; totalMs?: number };
	abort?: 'before' | number;
	replies?: Reply[];
};

const text = { type: 'text', text: 'Grüezi 🥐 <b>&</b>' };
const usageOf = (extra: Record<string, unknown> = {}) => ({
	input_tokens: 1234,
	output_tokens: 567,
	...extra
});
const message = (extra: Record<string, unknown> = {}) => ({
	id: 'msg_1',
	type: 'message',
	role: 'assistant',
	model: 'claude-opus-5-5',
	content: [text],
	stop_reason: 'end_turn',
	stop_sequence: null,
	usage: usageOf(),
	...extra
});
const ok = (body: unknown, headers: Record<string, string> = {}): Reply => ({
	headers: { 'content-type': 'application/json', 'request-id': 'req_1', ...headers },
	body: typeof body === 'string' ? body : JSON.stringify(body)
});
const refused = (status: number, body: unknown, headers: Record<string, string> = {}): Reply => ({
	...ok(body, headers),
	status
});
const apiError = (type: string, message: string, extra: Record<string, unknown> = {}) => ({
	type: 'error',
	error: { type, message, ...extra }
});

const sse = (events: [string, unknown][]) =>
	events.map(
		([event, data]) =>
			`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
	);
const start = (extra: Record<string, unknown> = {}): [string, unknown] => [
	'message_start',
	{
		type: 'message_start',
		message: message({
			content: [],
			stop_reason: null,
			usage: usageOf({ output_tokens: 1, cache_read_input_tokens: null }),
			...extra
		})
	}
];
const blockStart = (index: number, content_block: unknown): [string, unknown] => [
	'content_block_start',
	{ type: 'content_block_start', index, content_block }
];
const delta = (index: number, delta: unknown): [string, unknown] => [
	'content_block_delta',
	{ type: 'content_block_delta', index, delta }
];
const blockStop = (index: number): [string, unknown] => [
	'content_block_stop',
	{ type: 'content_block_stop', index }
];
const messageDelta = (
	delta: Record<string, unknown> = {},
	usage: Record<string, unknown> = {}
): [string, unknown] => [
	'message_delta',
	{
		type: 'message_delta',
		delta: { stop_reason: 'end_turn', stop_sequence: null, ...delta },
		usage: { output_tokens: 99, ...usage }
	}
];
const messageStop: [string, unknown] = ['message_stop', { type: 'message_stop' }];
const textTurn: [string, unknown][] = [
	start(),
	['ping', { type: 'ping' }],
	blockStart(0, { type: 'text', text: '' }),
	delta(0, { type: 'text_delta', text: 'Grü' }),
	delta(0, { type: 'text_delta', text: 'ezi 🥐' }),
	delta(0, {
		type: 'citations_delta',
		citation: { type: 'web_search_result_location', url: 'https://a' }
	}),
	blockStop(0),
	messageDelta(),
	messageStop
];
const toolTurn: [string, unknown][] = [
	start({ container: null }),
	blockStart(0, { type: 'thinking', thinking: '', signature: '' }),
	delta(0, { type: 'thinking_delta', thinking: 'hm' }),
	delta(0, { type: 'signature_delta', signature: 'sig' }),
	blockStop(0),
	blockStart(1, { type: 'tool_use', id: 'toolu 1', name: 'log_food', input: {} }),
	delta(1, { type: 'input_json_delta', partial_json: '' }),
	delta(1, { type: 'input_json_delta', partial_json: '{"name":"Brot","n":1.5' }),
	delta(1, {
		type: 'input_json_delta',
		partial_json: ',"list":[true,null,{"a":"\\u00e4"}],"cut":"x'
	}),
	delta(1, { type: 'input_json_delta', partial_json: '"}' }),
	blockStop(1),
	blockStart(2, { type: 'server_tool_use', id: 'srv', name: 'web_search' }),
	delta(2, { type: 'input_json_delta', partial_json: '{"query":"x"}' }),
	blockStop(2),
	blockStart(3, {
		type: 'fallback',
		from: { model: 'claude-opus-5-5' },
		to: { model: 'claude-sonnet-5-5' }
	}),
	blockStop(3),
	messageDelta(
		{
			stop_reason: 'tool_use',
			container: { id: 'cnt', expires_at: '2030-01-01T00:00:00Z' },
			stop_details: null
		},
		{
			input_tokens: 2000,
			cache_creation_input_tokens: 10,
			cache_read_input_tokens: 20,
			server_tool_use: { web_search_requests: 2, web_fetch_requests: 1 },
			output_tokens_details: { thinking_tokens: 3 },
			iterations: [{ type: 'message' }]
		}
	),
	messageStop
];
const stream = (events: [string, unknown][] | string[], extra: Partial<Reply> = {}): Reply => ({
	headers: { 'content-type': 'text/event-stream', 'request-id': 'req_s' },
	chunks: typeof events[0] === 'string' ? (events as string[]) : sse(events as [string, unknown][]),
	...extra
});
const split = (all: string, size: number) => {
	const out: string[] = [];
	const chars = [...all];
	for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(''));
	return out;
};

const tools = [
	{ name: 'log_food', description: 'log', input_schema: { type: 'object' }, strict: true },
	{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 },
	{ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 2, max_content_tokens: 5000 }
];
const history = [
	{ role: 'user', content: 'plain' },
	{
		role: 'user',
		content: [
			{
				type: 'image',
				source: { type: 'base64', media_type: 'image/png', data: 'AAAA'.repeat(50) }
			},
			{ type: 'text', text: 'what is this', cache_control: { type: 'ephemeral' } }
		]
	},
	{
		role: 'assistant',
		content: [
			{ type: 'thinking', thinking: 'a', signature: 's' },
			{ type: 'server_tool_use', id: 'srv', name: 'web_search', input: {} },
			{ type: 'web_search_tool_result', tool_use_id: 'srv', content: [] },
			{ type: 'tool_use', id: 'call:1.x', name: 'log_food', input: { a: 1 } }
		]
	},
	{
		role: 'user',
		content: [
			{ type: 'tool_result', tool_use_id: 'call:1.x', content: 'ok' },
			{ type: 'container_upload', file_id: 'f' }
		]
	},
	{ role: 'assistant', content: [{ type: 'server_tool_use', id: 's2', name: 'x', input: {} }] },
	{ role: 'user', content: 'again' }
];

const errorCases: [string, Reply][] = [
	[
		'400',
		refused(
			400,
			apiError(
				'invalid_request_error',
				'messages.1: `tool_use` ids `a b c` "secret" sk-ant-abc https://x.y/z?q=1'
			)
		)
	],
	['400 long prompt', refused(400, apiError('invalid_request_error', 'prompt is too long: 9 > 8'))],
	[
		'400 web fetch',
		refused(
			400,
			apiError(
				'invalid_request_error',
				'tools.0.web_fetch_20260209: not enabled ' + 'word '.repeat(80)
			)
		)
	],
	[
		'400 spend limit',
		refused(
			400,
			apiError(
				'invalid_request_error',
				'You have reached your specified API usage limits. Resets soon.'
			)
		)
	],
	[
		'400 credit',
		refused(
			400,
			apiError('invalid_request_error', 'Your credit balance is too low to access the API.')
		)
	],
	['401', refused(401, apiError('authentication_error', 'invalid x-api-key'))],
	['402', refused(402, apiError('billing_error', 'no money'))],
	['403', refused(403, apiError('permission_error', 'no'), { 'x-should-retry': 'true' })],
	['404', refused(404, apiError('not_found_error', "model: 'x'"))],
	['409', refused(409, apiError('conflict', 'x'))],
	['413', refused(413, apiError('request_too_large', 'x'))],
	['422', refused(422, apiError('invalid_request_error', 'x'))],
	['429', refused(429, apiError('rate_limit_error', 'slow'), { 'retry-after': '12' })],
	[
		'429 ms',
		refused(429, apiError('rate_limit_error', 'slow'), {
			'retry-after': '12',
			'retry-after-ms': '250'
		})
	],
	[
		'429 cap',
		refused(
			429,
			apiError('rate_limit_error', 'cap', {
				details: { error_code: 'enforced_spend_limit_reached' }
			})
		)
	],
	['429 junk retry', refused(429, {}, { 'retry-after': 'soon', 'retry-after-ms': '-1' })],
	['500', refused(500, apiError('api_error', 'boom'))],
	['503', refused(503, 'upstream sent <html>')],
	['529', refused(529, apiError('overloaded_error', 'Overloaded'), { 'retry-after': '0' })],
	['502 empty', { status: 502 }],
	['400 no detail', refused(400, { error: 'x' })],
	['300', { status: 300, headers: {}, body: 'choose' }],
	['not json', ok('this is not json')],
	['not json typed text', ok('plain', { 'content-type': 'text/plain' })],
	['no usage', ok({ type: 'message' })],
	['no content', { status: 204 }],
	['null body', ok('null')],
	['empty text', ok('', { 'content-type': 'text/plain' })],
	['dropped', { drop: true }]
];
const openRouterErrors: [string, Reply][] = [
	[
		'in flight',
		refused(
			429,
			{ error: { message: 'x', metadata: { limit_source: 'openrouter_in_flight_budget' } } },
			{ 'retry-after': '3' }
		)
	],
	[
		'key limit',
		refused(403, { error: { message: 'x' }, metadata: { limit_source: 'openrouter_key_limit' } })
	],
	['402', refused(402, { error: { message: 'x', error_type: 'payment_required' } })],
	['billing', refused(400, apiError('billing_error', 'x'))],
	['429', refused(429, apiError('rate_limit_error', 'x'), { 'x-generation-id': 'gen_e' })],
	[
		'context',
		refused(400, {
			error: { error_type: 'context_length_exceeded', message: 'x' },
			request_id: 'r_body'
		})
	],
	['401', refused(401, apiError('authentication_error', 'x'))],
	['408', refused(408, { error: { message: 'x' } })],
	['refusal', refused(403, { error: { error_type: 'content_policy_violation', message: 'x' } })],
	['404', refused(404, apiError('not_found_error', 'x'))],
	['503', refused(503, { error: { message: 'no provider' } })],
	['503 overloaded', refused(503, apiError('overloaded_error', 'x'))],
	[
		'403 permission',
		refused(403, {
			error: { type: 'permission_error', error_type: 'permission_denied', message: 'x' }
		})
	],
	['403 other', refused(403, { error: { message: 'x' } })],
	['500', refused(500, 'x')],
	['422', refused(422, null)],
	['302 api', { status: 300, body: JSON.stringify({ error: { type: 'api_error' } }) }],
	[
		'300 invalid',
		{ status: 300, body: JSON.stringify({ error: { type: 'invalid_request_error' } }) }
	],
	['300 other', { status: 300, body: '{}' }],
	['dropped', { drop: true }],
	['not json', ok('<html>')],
	['no content', { status: 204 }],
	['null body', ok('null')]
];

const callCases: CallCase[] = [
	{
		name: 'create',
		replies: [
			ok(
				message({
					usage: usageOf({
						cache_read_input_tokens: 5,
						cache_creation_input_tokens: null,
						server_tool_use: { web_search_requests: 1 }
					})
				})
			)
		]
	},
	{
		name: 'create with tools and images',
		options: {
			imageCount: 2,
			maxTokens: 999,
			params: {
				system: [{ type: 'text', text: 'sys' }],
				tools,
				messages: history,
				container: 'cnt_1'
			}
		},
		replies: [ok(message({ stop_reason: 'tool_use' }), { 'request-id': '' })]
	},
	...['refusal', 'max_tokens', 'stop_sequence', 'pause_turn', 'model_context_window_exceeded'].map(
		(stop_reason): CallCase => ({
			name: stop_reason,
			replies: [
				ok(message({ stop_reason, stop_details: { type: stop_reason, category: 'cyber' } }))
			]
		})
	),
	{
		name: 'no request id',
		replies: [ok(message({ model: 'claude-unknown-1' }), { 'request-id': '' })]
	},
	...errorCases.map(([name, reply]): CallCase => ({ name: `error ${name}`, replies: [reply] })),
	...errorCases.slice(0, 3).map(([name, reply]): CallCase => ({
		name: `stream error ${name}`,
		stream: {},
		replies: [reply]
	})),
	{ name: 'stream dropped', stream: {}, replies: [{ drop: true }] },
	{ name: 'stream text', stream: {}, replies: [stream(textTurn)] },
	{
		name: 'stream in pieces',
		stream: {},
		replies: [stream(split(sse(textTurn).join('').replaceAll('\n', '\r\n'), 7))]
	},
	{ name: 'stream tools', stream: {}, replies: [stream(toolTurn)] },
	{
		name: 'stream refusal',
		stream: {},
		replies: [
			stream([
				start(),
				messageDelta(
					{ stop_reason: 'refusal', stop_details: { category: null } },
					{ input_tokens: null }
				),
				messageStop
			])
		]
	},
	{
		name: 'stream without event names',
		stream: {},
		replies: [stream(sse(textTurn).map((e) => e.replace(/^event: .*\n/, '')))]
	},
	{
		name: 'stream odd lines',
		stream: {},
		replies: [
			stream([': comment\n\n', 'data\n\n', 'event: unknown\ndata: {}\n\n', ...sse(textTurn)])
		]
	},
	{
		name: 'stream bad tool json',
		stream: {},
		replies: [
			stream([
				start(),
				blockStart(0, { type: 'tool_use', id: 't', name: 'n', input: {} }),
				delta(0, { type: 'input_json_delta', partial_json: '{"a": tru, }}' }),
				blockStop(0),
				messageDelta(),
				messageStop
			])
		]
	},
	{
		name: 'stream bad data',
		stream: {},
		replies: [stream([start(), ['content_block_start', '{oops']])]
	},
	{
		name: 'stream error event',
		stream: {},
		replies: [stream([start(), ['error', apiError('overloaded_error', 'Overloaded')]])]
	},
	{
		name: 'stream error event text',
		stream: {},
		replies: [stream([start(), ['error', 'not json']])]
	},
	{ name: 'stream ends early', stream: {}, replies: [stream(textTurn.slice(0, 5))] },
	{ name: 'stream ends after delta', stream: {}, replies: [stream(textTurn.slice(0, -1))] },
	{ name: 'stream cut', stream: {}, replies: [stream(textTurn.slice(0, 5), { cut: true })] },
	{
		name: 'stream cut before anything',
		stream: {},
		replies: [stream([''].slice(1), { chunks: [], cut: true })]
	},
	{
		name: 'stream empty',
		stream: {},
		replies: [{ headers: { 'content-type': 'text/event-stream' } }]
	},
	{
		name: 'stream no start',
		stream: {},
		replies: [stream([blockStart(0, { type: 'text', text: '' })])]
	},
	{ name: 'stream two starts', stream: {}, replies: [stream([start(), start()])] },
	{ name: 'stream stop without start', stream: {}, replies: [stream([messageStop])] },
	{
		name: 'stream delta without block',
		stream: {},
		replies: [
			stream([start(), delta(3, { type: 'text_delta', text: 'x' }), messageDelta(), messageStop])
		]
	},
	{
		name: 'stream unknown delta',
		stream: {},
		replies: [
			stream([
				start(),
				blockStart(0, { type: 'text', text: '' }),
				delta(0, { type: 'new_delta' }),
				blockStop(0),
				messageDelta(),
				messageStop
			])
		]
	},
	{
		name: 'stream idle',
		stream: { idleMs: 200 },
		replies: [stream(textTurn.slice(0, 4), { hang: true })]
	},
	{
		name: 'stream total',
		stream: { totalMs: 200 },
		replies: [stream(textTurn.slice(0, 4), { hang: true })]
	},
	{
		name: 'stream aborted',
		stream: {},
		abort: 100,
		replies: [stream(textTurn.slice(0, 4), { hang: true })]
	},
	{ name: 'aborted before', abort: 'before' },
	...Object.entries({
		'text of other kinds': [
			start(),
			blockStart(0, { type: 'text', text: 'a' }),
			...[5, 1.5e21, true, null, [1, null, [2]], { x: 1 }, undefined].map((value) =>
				delta(0, { type: 'text_delta', text: value })
			),
			blockStop(0),
			messageDelta(),
			messageStop
		],
		'delta without delta': [
			start(),
			blockStart(0, { type: 'text', text: '' }),
			['content_block_delta', { type: 'content_block_delta', index: 0 }]
		],
		'text delta on a tool': [
			start(),
			blockStart(0, { type: 'tool_use', id: 't', name: 'n', input: {} }),
			delta(0, { type: 'text_delta', text: 'x' }),
			delta(0, { type: 'thinking_delta', thinking: 'y' }),
			delta(0, { type: 'signature_delta', signature: 'z' }),
			delta(0, { type: 'citations_delta', citation: {} }),
			blockStop(0),
			messageDelta(),
			messageStop
		],
		'json delta on text': [
			start(),
			blockStart(0, { type: 'text', text: '' }),
			delta(0, { type: 'input_json_delta', partial_json: '{}' }),
			blockStop(0),
			messageDelta(),
			messageStop
		],
		'start without content': [start({ content: null }), blockStart(0, { type: 'text', text: '' })],
		'stop without content': [start({ content: null }), blockStop(0)],
		'delta of no content': [start({ content: null }), delta(0, { type: 'text_delta', text: 'x' })],
		'stop without blocks': [start(), blockStop(0)],
		'message delta without usage': [
			start(),
			['message_delta', { type: 'message_delta', delta: {} }]
		],
		'message delta without delta': [
			start(),
			['message_delta', { type: 'message_delta', usage: { output_tokens: 1 } }]
		],
		'message delta before start': [messageDelta()],
		'block stop before start': [blockStop(0)],
		'null event': [start(), ['message_delta', 'null']],
		'number event': [start(), ['message_delta', '5'], messageDelta(), messageStop],
		'start without message': [['message_start', { type: 'message_start' }]],
		'no usage at the start': [start({ usage: null }), messageDelta(), messageStop],
		'fallback block': [
			start(),
			blockStart(0, { type: 'fallback', to: { model: 'claude-sonnet-5-5' } }),
			blockStart(1, { type: 'text', text: '' }),
			blockStop(1),
			messageDelta(),
			messageStop
		]
	}).map(([name, events]): CallCase => ({
		name: `stream ${name}`,
		stream: {},
		replies: [stream(events as [string, unknown][])]
	})),
	{
		name: 'openrouter citations and empty turns',
		options: {
			model: 'openrouter:acme/one',
			params: {
				system: [],
				tools: [],
				messages: [
					{ role: 'assistant', content: [{ type: 'text', text: 't', citations: [] }] },
					{ role: 'user', content: [] }
				]
			}
		},
		replies: [ok(message({ content: 'no list' }))]
	},
	{
		name: 'openrouter',
		options: {
			model: 'openrouter:acme/one',
			params: { system: [{ type: 'text', text: 'sys' }], tools, messages: history, container: 'c' }
		},
		replies: [
			ok(
				message({
					model: 'acme/one-2026',
					content: [
						text,
						{ type: 'tool_use', id: 'fn.log:1', name: 'log_food', input: {} },
						{ type: 'tool_use', id: 'fine_id-1', name: 'x', input: {} }
					],
					usage: usageOf({ cost: 0.0123456789, is_byok: false })
				}),
				{ 'x-generation-id': 'gen_1' }
			)
		]
	},
	{
		name: 'openrouter byok',
		options: { model: 'openrouter:acme/one' },
		replies: [
			ok(
				message({
					usage: usageOf({
						cost: 0.5,
						is_byok: true,
						cost_details: { upstream_inference_cost: 0.25 }
					})
				})
			)
		]
	},
	{
		name: 'openrouter blind, no cost, long prompt',
		options: { model: 'openrouter:acme/blind', maxTokens: 100000 },
		replies: [
			ok(
				message({
					usage: {
						input_tokens: 'many',
						output_tokens: 5,
						cache_read_input_tokens: -3,
						cache_creation_input_tokens: 90000,
						cost: -1
					}
				})
			)
		]
	},
	{
		name: 'openrouter no usage',
		options: { model: 'openrouter:acme/one' },
		replies: [ok(message({ usage: undefined, id: undefined }))]
	},
	{
		name: 'openrouter not a message',
		options: { model: 'openrouter:acme/one' },
		replies: [ok({ type: 'message' })]
	},
	{
		name: 'openrouter stream',
		options: { model: 'openrouter:acme/one' },
		stream: {},
		replies: [
			stream([
				start({ usage: usageOf({ cost: 7 }) }),
				blockStart(0, { type: 'text', text: '' }),
				delta(0, { type: 'text_delta', text: 'hi' }),
				blockStop(0),
				messageDelta({}, { cost: 0.002, cost_details: null }),
				messageStop
			])
		]
	},
	{
		name: 'openrouter stream without cost',
		options: { model: 'openrouter:acme/one' },
		stream: {},
		replies: [
			stream([start({ usage: usageOf({ cost: 7, is_byok: true }) }), messageDelta(), messageStop])
		]
	},
	{
		name: 'openrouter stream error event',
		options: { model: 'openrouter:acme/one' },
		stream: {},
		replies: [
			stream([start(), ['error', { error: { error_type: 'rate_limit_exceeded', message: 'x' } }]])
		]
	},
	{
		name: 'openrouter stream cut',
		options: { model: 'openrouter:acme/one' },
		stream: {},
		replies: [stream(textTurn.slice(0, 5), { cut: true })]
	},
	{
		name: 'openrouter blind with photo',
		options: { model: 'openrouter:acme/blind', imageCount: 1 }
	},
	{ name: 'openrouter disabled', options: { model: 'openrouter:acme/off' } },
	{ name: 'openrouter missing', options: { model: 'openrouter:acme/missing' } },
	...openRouterErrors.map(([name, reply]): CallCase => ({
		name: `openrouter error ${name}`,
		options: { model: 'openrouter:acme/one' },
		replies: [reply]
	})),
	{ name: 'switched off', setup: [...users, access()] },
	{ name: 'no access', setup: [...users, enabled] },
	{
		name: 'access off',
		setup: [
			...users,
			enabled,
			`INSERT INTO claude_access (user_id, enabled) VALUES ('${U1}', false)`
		]
	},
	{ name: 'user budget', setup: [...users, enabled, access(', monthly_budget_usd', ', 0.01')] },
	{
		name: 'global budget',
		setup: [
			...users,
			enabled,
			access(),
			`INSERT INTO claude_usage (user_id, feature, model, status, cost_usd) VALUES ('${U2}', 'chat', 'm', 'succeeded', 99.999)`
		]
	},
	{
		name: 'old spend does not count',
		setup: [
			...users,
			enabled,
			access(),
			`INSERT INTO claude_usage (user_id, feature, model, status, cost_usd, created_at) VALUES ('${U1}', 'chat', 'm', 'succeeded', 99, now() - interval '40 days')`
		],
		replies: [ok(message())]
	},
	{
		name: 'task without the processor',
		options: { feature: 'ai_task' },
		setup: [...users, enabled, access()]
	},
	{
		name: 'task with another processor',
		options: { feature: 'ai_task' },
		setup: [
			...users,
			enabled,
			access(),
			`INSERT INTO user_preferences (user_id, ai_task_processor) VALUES ('${U1}', 'assistant')`
		]
	},
	{
		name: 'task',
		options: { feature: 'ai_task', aiTaskId: TASK },
		setup: [
			...users,
			enabled,
			access(),
			`INSERT INTO user_preferences (user_id, ai_task_processor) VALUES ('${U1}', 'claude')`,
			`INSERT INTO ai_tasks (id, user_id, status, description, date) VALUES ('${TASK}', '${U1}', 'pending', 'x', '2026-01-01')`
		],
		replies: [ok(message())]
	}
];

const calls = [];
for (const c of callCases) {
	const setup = c.setup ?? ready;
	await reset(setup);
	replies = [...(c.replies ?? [])];
	requests = [];
	const events: unknown[] = [];
	const options = {
		userId: U1,
		feature: 'chat',
		model: 'claude-opus-5-5',
		imageCount: 0,
		params: { system: [], tools: [], messages: [{ role: 'user', content: 'hi' }] },
		...c.options
	};
	const controller = new AbortController();
	if (c.abort === 'before') controller.abort();
	else if (c.abort !== undefined) setTimeout(() => controller.abort(), c.abort);
	const result = await outcome(async () => {
		const response = await call.callClaude({
			...options,
			params: options.params as never,
			signal: c.abort === undefined ? undefined : controller.signal,
			stream: c.stream && {
				...c.stream,
				onText: (delta) => events.push(['text', String(delta)]),
				onBlock: (block) => events.push(['block', JSON.parse(JSON.stringify(block ?? null))])
			}
		});
		const { _request_id, ...body } = response as unknown as Record<string, unknown>;
		return { message: body, requestId: _request_id ?? null };
	});
	calls.push({
		name: c.name,
		setup,
		options,
		stream: c.stream ?? null,
		abort: c.abort ?? null,
		replies: c.replies ?? [],
		requests,
		events,
		result,
		rows: await rows()
	});
}

const gateSetups: string[][] = [
	[...users],
	[...users, enabled],
	[...users, enabled, access()],
	[
		...ready,
		`INSERT INTO user_preferences (user_id, ai_task_processor) VALUES ('${U1}', 'claude')`
	],
	[
		...users,
		enabled,
		access(', model, task_model', `, 'openrouter:acme/gone', 'claude-retired-1'`)
	],
	[
		...users,
		enabled,
		model('acme/one'),
		access(
			', model, fallback_models, task_model, task_fallback_models',
			`, 'openrouter:acme/one', '{claude-sonnet-5-5}', 'openrouter:acme/off', '{openrouter:acme/one,claude-haiku-5-5}'`
		)
	],
	[...users, enabled, access(', monthly_budget_usd', ', 0.2')],
	[
		...users,
		enabled,
		access(),
		`INSERT INTO claude_usage (user_id, feature, model, status, cost_usd) VALUES ('${U2}', 'chat', 'm', 'succeeded', 99.9)`
	],
	[
		...users,
		enabled,
		access(', monthly_budget_usd', ', 5'),
		`INSERT INTO claude_usage (user_id, feature, model, status, reserved_usd) VALUES ('${U1}', 'chat', 'm', 'reserved', 6)`
	],
	[
		...users,
		enabled,
		access(),
		`INSERT INTO user_preferences (user_id, ai_research_nutrients, ai_web_research, ai_real_servings, ai_task_create_foods) VALUES ('${U1}', false, false, false, false)`
	]
];
const chatMinimum = Object.assign((m: string) => pricing.maxCallCostUsd(m, 65_000, 8000), {
	feature: 'chat' as const
});
const gates = [];
for (const setup of gateSetups) {
	await reset(setup);
	gates.push({
		setup,
		allowed: await outcome(() => capability.assertClaudeAllowed(U1)),
		gates: await outcome(() => capability.assertClaudeGates(U1)),
		states: await outcome(() =>
			capability.gateStatesFor(U1, [capability.minTaskCallUsd, chatMinimum])
		),
		headroom: await outcome(() => capability.getClaudeHeadroom(U1)),
		capability: await capability.getClaudeCapabilitySafe(U1),
		options: await assistant.loadAssistantOptions(U1),
		spend: await usage.getMonthSpendByProvider((await import('../../../src/lib/server/db')).getDB())
	});
}

const staleSetup = [
	...users,
	...[1, 9, 11, 500].map(
		(minutes) =>
			`INSERT INTO claude_usage (user_id, feature, model, status, reserved_usd, created_at) VALUES ('${U1}', 'chat', 'm${minutes}', 'reserved', 0.5, now() - interval '${minutes} minutes')`
	),
	`INSERT INTO claude_usage (user_id, feature, model, status, created_at) VALUES ('${U1}', 'chat', 'done', 'succeeded', now() - interval '1 day')`
];
await reset(staleSetup);
const stale = {
	setup: staleSetup,
	count: await budget.abandonStaleReservations(),
	rows: await rows()
};

// Model lists and fallbacks, with a catalog set by hand.
await reset(ready);
await catalog.loadModelCatalog();
const entries = cache.catalogEntries();
const ids = [
	'claude-opus-5-5',
	'claude-sonnet-5-5',
	'claude-haiku-5-5',
	'claude-fable-5-1',
	'claude-retired-1',
	'openrouter:acme/one',
	'openrouter:acme/blind',
	'openrouter:acme/off',
	'openrouter:acme/gone'
];
const choices = [
	null,
	{ model: null },
	{
		model: 'claude-sonnet-5-5',
		fallbackModels: ['claude-retired-1', 'claude-opus-5-5', 'openrouter:acme/one']
	},
	{
		model: 'openrouter:acme/off',
		fallbackModels: [],
		taskModel: 'claude-fable-5-1',
		taskFallbackModels: ['openrouter:acme/blind']
	},
	{ model: null, fallbackModels: ['x'], taskModel: 'openrouter:acme/gone' }
];
const lists = [];
for (const choice of choices) {
	for (const feature of ['task', 'chat'] as const) {
		for (const defaults of [['claude-opus-5-5'], ['claude-retired-1', 'openrouter:acme/one']]) {
			const list = models.modelList(choice, feature, defaults);
			lists.push({
				choice,
				feature,
				defaults,
				list,
				usable: models.usableModels(list),
				leading: models.leadingModel(list),
				ids: models.listedIds(choice).map((id) => id ?? '')
			});
		}
	}
}
const supports = ids.map((id) => ({
	id,
	support: models.modelSupport(id),
	usable: models.isModelUsable(id, true),
	selectable: models.isSelectableModel(id),
	label: models.claudeModelLabel(id),
	search: models.webSearchTool(id, 3),
	fetch: models.webFetchTool(id, 2),
	tools: models.serverTools(id, { webSearches: 1, webFetches: 0 }),
	task: models.taskServerTools(id),
	plain: models.taskServerTools(id, false),
	pricing: [0, 300_000].map((promptTokens) => {
		const { input, output, cacheWrite, cacheRead } = pricing.pricingFor(id, promptTokens);
		return { input, output, cacheWrite, cacheRead };
	}),
	price: pricing.priceUsage(id, {
		input_tokens: 150_000,
		output_tokens: 9_999,
		cache_creation_input_tokens: 70_000,
		cache_read_input_tokens: 33,
		server_tool_use: { web_search_requests: 2, web_fetch_requests: 1 }
	}),
	max: [
		pricing.maxCallCostUsd(id, 1000, 100),
		pricing.maxCallCostUsd(id, 190_000, 8000, {
			webSearches: 5,
			webFetches: 3,
			webFetchTokens: 30_000
		})
	]
}));
models.rejectWebFetch();
const afterRejection = models.taskServerTools('claude-opus-5-5');
models.resetWebFetchForTests();

const apiFailure = (init: Record<string, unknown>) => ({ class: 'api', retryable: false, ...init });
const thrown = (f: Record<string, unknown>) =>
	f.class === 'gate'
		? new errors.ClaudeGateError(f.code as never)
		: f.class === 'api'
			? new errors.ClaudeApiError(f as never)
			: new errors.ClaudeAbortedError();
const failures = [
	apiFailure({ kind: 'server', status: 500, retryable: true }),
	apiFailure({ kind: 'rate_limited', status: 429, retryable: true, retryAfterMs: 120_000 }),
	apiFailure({ kind: 'credits_exhausted', status: 402 }),
	apiFailure({ kind: 'auth', status: 401 }),
	apiFailure({ kind: 'auth', status: 403 }),
	apiFailure({ kind: 'invalid_request', status: 400 }),
	apiFailure({ kind: 'invalid_request', status: 404 }),
	apiFailure({ kind: 'invalid_request', topic: 'images_unsupported' }),
	apiFailure({ kind: 'invalid_request', status: 400, topic: 'refusal' }),
	{ class: 'gate', code: 'user_budget_exhausted' },
	{ class: 'gate', code: 'no_access' },
	{ class: 'gate', code: 'disabled' },
	{ class: 'aborted' }
];
const routeList = [
	'claude-opus-5-5',
	'openrouter:acme/one',
	'claude-sonnet-5-5',
	'openrouter:acme/blind'
];
const routes = [];
let seed = 7;
const int = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
for (let run = 0; run < 250; run++) {
	const list = run % 10 === 0 ? ['openrouter:acme/off'] : routeList.filter(() => int(4) > 0);
	const photos = int(2) === 0;
	const keep = int(3) === 0;
	if (!keep) fallback.resetPausesForTests();
	const steps: unknown[] = [];
	const created = await outcome(() => {
		const route = new fallback.ModelRoute(list, { feature: 'chat', photos });
		steps.push({ model: route.model });
		for (let i = int(5) + 1; i > 0; i--) {
			if (int(4) === 0) {
				route.succeeded();
				steps.push({ succeeded: true });
				continue;
			}
			const f = failures[int(failures.length)]!;
			const error = thrown(f);
			const hasNext = route.hasNext(error);
			try {
				steps.push({ failure: f, hasNext, model: route.next(error) });
			} catch (rethrown) {
				steps.push({ failure: f, hasNext, error: failure(rethrown), model: route.model });
			}
		}
		return true;
	});
	routes.push({
		list,
		photos,
		keep,
		created,
		steps,
		order: fallback.modelOrder(routeList, photos)
	});
}

const capabilities = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((bits) => ({
	nutrientDatabase: !!(bits & 1),
	swissDatabase: !!(bits & 2),
	webSearch: !!(bits & 4),
	webFetch: !!(bits & 8)
}));
const texts = {
	serving: [guidance.servingGuidance(true), guidance.servingGuidance(false)],
	unknown: guidance.UNKNOWN_GUIDANCE,
	research: capabilities.flatMap((c) =>
		[true, false].map((researchNutrients) => ({
			input: { researchNutrients, capabilities: c },
			text: guidance.researchGuidance({
				researchNutrients,
				capabilities: c,
				databaseStep: 'DB step.',
				swissStep: 'Swiss step.',
				subject: 'the food',
				report: 'your reply'
			})
		}))
	)
};

const now = Date.parse('2026-03-04T05:06:07.000Z');
const retry = [
	{},
	{ 'retry-after': '5' },
	{ 'retry-after': '0.5' },
	// Negative seconds are left out: Date.parse then guesses a date from the text,
	// which js.ParseDate does not.
	{ 'retry-after': '' },
	{ 'retry-after': 'soon' },
	{ 'retry-after': ' 7 ' },
	{ 'retry-after': '1e3' },
	{ 'retry-after': 'Wed, 04 Mar 2026 05:07:07 GMT' },
	{ 'retry-after': 'Wed, 04 Mar 2026 05:00:00 GMT' },
	{ 'retry-after-ms': '12.5', 'retry-after': '9' },
	{ 'retry-after-ms': '', 'retry-after': '9' },
	{ 'retry-after-ms': 'x', 'retry-after': '9' },
	{ 'retry-after-ms': '0' }
].map((headers) => ({
	headers,
	ms: signals.retryAfterMs(new Headers(headers as never), now) ?? null
}));

const scrub = [
	'',
	'plain message',
	'key sk-ant-api03_abc-DEF and sk- alone',
	'see HTTPS://user:pw@host/path?x=1 and ftp://a`b and a+b.c-d://x"y',
	'ids `toolu_01` and `two words` and `' + 'a'.repeat(65) + '` `` ` unclosed',
	'"quoted" \'single\' "unclosed',
	'token ' + 'Ab1+/='.repeat(9) + ' end',
	'x'.repeat(299),
	'ä🥐 '.repeat(100),
	'y '.repeat(149) + '🥐 tail'
].map((input) => ({ input, output: errors.scrubApiErrorMessage(input) }));
const details = [
	null,
	'x',
	[],
	{},
	{ error: 'x' },
	{ error: {} },
	{ error: { type: 'a' } },
	{ error: { error_type: 'b', type: 'a', message: 'm' } },
	{ error: { message: 'only' } },
	{ error: { type: 5, message: 6 } }
].map((body) => ({ body, detail: errors.apiErrorDetail(body) ?? null }));

const partial = [];
const fragments = [
	'{',
	'}',
	'[',
	']',
	',',
	':',
	'"a"',
	'"b',
	'\\',
	'1',
	'-2.5',
	'.',
	'e',
	'true',
	'tru',
	'null',
	'false',
	' ',
	'\n',
	'"\\u00e4"',
	'"x\\"y"',
	'+',
	'#',
	'ä'
];
const inputs = ['', '{', '{"a": 1, "b": "x', '[1, [2, {"a":', '"abc', '{"a":-', '1.', '{"a":1,}'];
for (let i = 0; i < 3000; i++) {
	inputs.push(Array.from({ length: int(9) + 1 }, () => fragments[int(fragments.length)]).join(''));
}
for (const input of inputs) {
	try {
		partial.push({ input, output: JSON.stringify(partialParse(input)) ?? null });
	} catch {
		partial.push({ input, failed: true });
	}
}

const misc = {
	toolUseIds: [
		'a',
		'A_1-b',
		'',
		'call:1.x',
		'ü',
		'a b',
		'functions.log_food:0',
		'x'.repeat(80) + '.'
	].map((id) => ({ id, portable: openrouter.portableToolUseId(id) })),
	budgets: [null, undefined, 0, 2.5].map((value) => ({
		value: value ?? null,
		effective: usage.effectiveUserBudgetUsd(
			value === undefined ? undefined : { monthlyBudgetUsd: value }
		)
	})),
	allowance: [
		tools,
		[
			{ type: 'web_fetch_x', max_uses: null },
			{ type: '', max_uses: 1 },
			{ name: 'n', max_uses: 1 },
			{ type: 'web_fetch_20260209', max_uses: 2 }
		]
	].map((list) => ({ tools: list, allowance: call.serverToolAllowanceOf(list as never) })),
	estimates: [
		{ system: [], tools: [], messages: history },
		{ system: [{ type: 'text', text: 'ä🥐\u2028' }], tools, messages: [], container: 'c' }
	].map((params) => ({ params, tokens: call.estimateInputTokens(params as never, 3) }))
};

write('claude', {
	calls,
	gates,
	stale: [stale],
	entries: [entries],
	lists,
	supports,
	afterRejection: [afterRejection],
	routes,
	texts: [texts],
	retry,
	scrub,
	details,
	partial,
	misc: [misc]
});

server.stop(true);
await sql.end();
await (await import('../../../src/lib/server/db')).closeDB?.();
await admin.unsafe(`DROP DATABASE "${DATABASE}" WITH (FORCE)`);
await admin.end();
process.exit(0);
