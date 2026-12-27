// Run from the repository root:
//   bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/mcp.ts
import * as T from '../../../node_modules/@modelcontextprotocol/sdk/dist/esm/types.js';
import { randomizer, record, write } from './lib';

const r = randomizer();
const odd = (): unknown =>
	r.pick([null, true, 0, 1, 1.5, -1, 2 ** 53, '', 'a', 'light', [], [1], {}, { a: 1 }]);
/** A value of the shape, or now and then anything else. */
type Shape = () => unknown;
const or =
	(shape: Shape, p = 0.12): Shape =>
	() =>
		r.chance(p) ? odd() : shape();
const obj = (fields: Record<string, Shape>, keep = 0.75): Shape =>
	or(() => {
		const out: Record<string, unknown> = {};
		for (const [key, make] of Object.entries(fields)) if (r.chance(keep)) out[key] = make();
		if (r.chance(0.05)) out[r.pick(['extra', 'z', '1'])] = odd();
		return out;
	}, 0.08);
const list = (item: Shape, max = 3): Shape => or(() => r.list(max, item));
const map = (item: Shape, max = 3): Shape =>
	or(() =>
		Object.fromEntries(r.list(max, () => [r.pick(['a', 'b', 'c', 'd']) + r.int(20), item()]))
	);
const text = or(() => r.pick(['a', 'b', '2.0', 'x y']));
const bool = or(() => r.chance(0.5));
const id = or(() => r.pick([0, 1, 7, -3, 'a', '', 1.5, 1e20]));
const anything = or(() => ({}), 0.4);

const meta = obj({
	progressToken: id,
	'io.modelcontextprotocol/related-task': obj({ taskId: text }),
	other: odd
});
const capabilities = obj({
	experimental: map(anything, 14),
	sampling: obj({ context: anything, tools: anything }),
	elicitation: obj({ form: obj({ applyDefaults: bool }, 0.5), url: anything }, 0.4),
	roots: obj({ listChanged: bool }),
	tasks: obj({
		list: anything,
		cancel: anything,
		requests: obj({
			sampling: obj({ createMessage: anything }),
			elicitation: obj({ create: anything })
		})
	}),
	extensions: map(anything)
});
const clientInfo = obj({
	name: text,
	title: text,
	icons: list(
		obj({ src: text, mimeType: text, sizes: list(text, 13), theme: or(() => 'dark', 0.3) }),
		13
	),
	version: text,
	websiteUrl: text,
	description: text
});

const methods: Record<string, [any, Shape]> = {
	initialize: [
		T.InitializeRequestSchema,
		obj({ protocolVersion: text, capabilities, clientInfo, _meta: meta }, 0.9)
	],
	ping: [T.PingRequestSchema, obj({ _meta: meta })],
	'tools/list': [T.ListToolsRequestSchema, obj({ cursor: text, _meta: meta })],
	'tools/call': [
		T.CallToolRequestSchema,
		obj({ name: text, arguments: map(odd), task: obj({ ttl: or(() => 5, 0.4) }, 0.4), _meta: meta })
	],
	'resources/read': [T.ReadResourceRequestSchema, obj({ uri: text })],
	'prompts/get': [T.GetPromptRequestSchema, obj({ name: text, arguments: map(text) })],
	'completion/complete': [
		T.CompleteRequestSchema,
		obj(
			{
				ref: obj({
					type: or(() => r.pick(['ref/prompt', 'ref/resource'])),
					name: text,
					uri: text
				}),
				argument: obj({ name: text, value: text }, 0.85),
				context: obj({ arguments: map(text) })
			},
			0.85
		)
	]
};

/** The request as the protocol hands it to the handler's schema: after the message parse. */
const parsed = (message: unknown) => {
	const result = T.JSONRPCMessageSchema.safeParse(message);
	return result.success ? result.data : undefined;
};

const times = <X>(n: number, make: () => X) => Array.from({ length: n }, make);
const requests = Object.entries(methods).flatMap(([method, [schema, params]]) =>
	times(method === 'initialize' ? 700 : 150, () => {
		const message: Record<string, unknown> = { jsonrpc: '2.0', id: 1, method };
		if (r.chance(0.95)) message.params = params();
		return [schema, message] as const;
	}).filter(([, message]) => parsed(message))
);

const messages = times(1500, () => [
	obj(
		{
			jsonrpc: or(() => '2.0'),
			id,
			method: text,
			params: obj({ _meta: meta, a: odd }, 0.5),
			result: obj({ _meta: meta, a: odd }),
			error: obj({ code: or(() => -32600), message: text, data: odd })
		},
		0.4
	)()
]) as [unknown][];
for (const extra of [
	'{"jsonrpc":"2.0","method":"a","__proto__":{}}',
	'{"jsonrpc":"2.0","method":"a","params":{"__proto__":1}}'
]) {
	messages.push([JSON.parse(extra)]);
}

const kind = (message: unknown) => {
	const data = parsed(message);
	if (data === undefined) return null;
	if (T.isJSONRPCRequest(data)) return 'request';
	return T.isJSONRPCNotification(data) ? 'notification' : 'response';
};

write('mcp/protocol', {
	messages: record(kind, messages),
	requests: record(
		(message: unknown) => {
			const schema = methods[(message as { method: string }).method][0];
			const result = schema.safeParse(parsed(message));
			return {
				error: result.success ? null : result.error.message,
				task:
					T.isTaskAugmentedRequestParams(parsed(message)!.params) && !!parsed(message)!.params.task,
				initialize: T.isInitializeRequest(parsed(message))
			};
		},
		requests.map(([, message]) => [message] as [unknown])
	),
	cancelled: record(
		(message: unknown) => {
			const result = T.CancelledNotificationSchema.safeParse(parsed(message));
			return (result.success && result.data.params.requestId) || null;
		},
		times(200, () => [
			{
				jsonrpc: '2.0',
				method: 'notifications/cancelled',
				params: obj({ requestId: id, reason: text })()
			}
		]).filter(([message]) => parsed(message)) as [unknown][]
	)
});
