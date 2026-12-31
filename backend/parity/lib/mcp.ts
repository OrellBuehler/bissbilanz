import type { RequestOptions, Scenario, Step, User } from './scenario';
import type { Side } from './config';

export type McpStep = Step & {
	/** The JSON-RPC messages of the event stream the TypeScript server answered with. */
	messages: any[];
	/** The result of the first message. */
	result: any;
	/** What a tool answered: the structured content, else the parsed text. */
	data: any;
	/** A placeholder for a value of `data`, filled in with each side's own. */
	ref: (path: string) => string;
};

const events = (text: string): any[] =>
	text
		.split('\n')
		.filter((line) => line.startsWith('data: '))
		.map((line) => JSON.parse(line.slice(6)));

const dataOf = (result: any) => {
	if (result?.structuredContent !== undefined) return result.structuredContent;
	const text = result?.content?.[0]?.text;
	// Errors are plain sentences.
	return /^[[{]/.test(text ?? '') ? JSON.parse(text) : text;
};

export const ACCEPT = 'application/json, text/event-stream';

/**
 * An MCP client of both servers at once. `initialize` opens the connection; every
 * answer is compared like any request.
 */
export const mcp = (t: Scenario, user: User) => {
	let session: string | undefined;
	let next = 0;

	const headers = (extra?: Record<string, string>): Record<string, string> => ({
		accept: ACCEPT,
		...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': '2025-11-25' } : {}),
		...extra
	});

	const post = async (body: unknown, options: RequestOptions = {}): Promise<McpStep> => {
		const step = await t.req(user, 'POST', '/api/mcp', {
			...options,
			...(options.raw === undefined ? { raw: JSON.stringify(body) } : {}),
			headers: headers({ 'content-type': 'application/json', ...options.headers })
		});
		const messages = events(step.ts.text);
		const result = messages[0]?.result;
		const ref = (path: string) => {
			const of = (side: Side) =>
				String(
					path.split('.').reduce((v, key) => v?.[key], dataOf(events(step[side].text)[0]?.result))
				);
			return t.refOf({ ts: of('ts'), go: of('go') });
		};
		return { ...step, messages, result, data: dataOf(result), ref };
	};

	const request = (method: string, params?: unknown, options?: RequestOptions) =>
		post({ jsonrpc: '2.0', id: ++next, method, ...(params ? { params } : {}) }, options);

	const initialize = async (options: RequestOptions = {}, protocolVersion = '2025-11-25') => {
		session = undefined;
		const step = await request(
			'initialize',
			{ protocolVersion, capabilities: {}, clientInfo: { name: 'parity', version: '1' } },
			options
		);
		const ids = { ts: '', go: '' };
		for (const side of ['ts', 'go'] as const) {
			ids[side] = step[side].headers.get('mcp-session-id') ?? '';
		}
		if (ids.ts) session = t.refOf(ids);
		return step;
	};

	return {
		post,
		request,
		initialize,
		headers,
		/** The placeholder of the connection's id. */
		get session() {
			return session;
		},
		call: (name: string, args?: unknown, options?: RequestOptions) =>
			request('tools/call', { name, ...(args === undefined ? {} : { arguments: args }) }, options),
		list: (
			what: 'tools' | 'prompts' | 'resources' | 'resources/templates' = 'tools',
			options?: RequestOptions
		) => request(`${what}/list`, undefined, options),
		read: (uri: string, options?: RequestOptions) => request('resources/read', { uri }, options),
		prompt: (name: string, args?: unknown, options?: RequestOptions) =>
			request('prompts/get', { name, ...(args === undefined ? {} : { arguments: args }) }, options),
		notify: (method: string, params?: unknown, options: RequestOptions = {}) =>
			post({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }, options),
		delete: (options: RequestOptions = {}) =>
			t.req(user, 'DELETE', '/api/mcp', { ...options, headers: headers(options.headers) }),
		get: (options: RequestOptions = {}) =>
			t.req(user, 'GET', '/api/mcp', {
				...options,
				headers: headers({ accept: 'text/event-stream', ...options.headers })
			})
	};
};
