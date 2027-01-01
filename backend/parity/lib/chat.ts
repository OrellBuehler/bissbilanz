import { CLAUDE_HOST, CLAUDE_PROFILE, answer, type ModelRequest, type Turn } from './claude';
import type { RequestOptions, Scenario, User } from './scenario';
import type { UpstreamReply } from './upstream';

export const chat = { serial: true, profile: CLAUDE_PROFILE };

const sse = (events: Record<string, unknown>[]) =>
	events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

/** Text in three deltas, cut between any two UTF-16 units. */
const pieces = (value: string) => {
	const third = Math.max(1, Math.ceil(value.length / 3));
	return [value.slice(0, third), value.slice(third, 2 * third), value.slice(2 * third)].filter(
		(piece) => piece !== ''
	);
};

/** The events of one content block. */
const blockEvents = (block: any, index: number): Record<string, unknown>[] => {
	const delta = (value: Record<string, unknown>) => ({
		type: 'content_block_delta',
		index,
		delta: value
	});
	let start = block;
	let deltas: Record<string, unknown>[] = [];
	if (block.type === 'text') {
		start = { type: 'text', text: '' };
		deltas = pieces(block.text).map((text) => delta({ type: 'text_delta', text }));
	} else if (block.type === 'thinking') {
		start = { type: 'thinking', thinking: '', signature: '' };
		deltas = [
			delta({ type: 'thinking_delta', thinking: block.thinking }),
			delta({ type: 'signature_delta', signature: block.signature })
		];
	} else if (block.type === 'tool_use' || block.type === 'server_tool_use') {
		start = { ...block, input: {} };
		deltas = pieces(JSON.stringify(block.input)).map((partial_json) =>
			delta({ type: 'input_json_delta', partial_json })
		);
	}
	return [
		{ type: 'content_block_start', index, content_block: start },
		...deltas,
		{ type: 'content_block_stop', index }
	];
};

/** A message of the Messages API as the stream of events the chat asks for. */
export const streamed = (message: any): Record<string, unknown>[] => {
	const { content, stop_reason, stop_sequence, usage, ...head } = message;
	return [
		{
			type: 'message_start',
			message: {
				...head,
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: { ...usage, output_tokens: 1 }
			}
		},
		...content.flatMap(blockEvents),
		{
			type: 'message_delta',
			delta: { stop_reason, stop_sequence },
			usage: { output_tokens: usage.output_tokens }
		},
		{ type: 'message_stop' }
	];
};

export const eventStream = (events: Record<string, unknown>[]): UpstreamReply => ({
	headers: { 'content-type': 'text/event-stream' },
	body: sse(events)
});

/** A turn whose stream breaks off after the first `count` events, then `tail`. */
export const broken = (
	content: any[],
	count: number,
	tail: Record<string, unknown>[] = []
): Turn => ({
	raw: eventStream([
		...streamed({
			id: 'msg_broken',
			type: 'message',
			role: 'assistant',
			model: 'claude-opus-5-5',
			content,
			stop_reason: 'end_turn',
			stop_sequence: null,
			usage: { input_tokens: 1000, output_tokens: 200 }
		}).slice(0, count),
		...tail
	])
});

/** A turn whose connection drops after the first `count` events; 0 is before any answer. */
export const dropped = (content: any[], count: number): Turn => {
	const turn = broken(content, count) as { raw: UpstreamReply };
	return { raw: { ...turn.raw, cut: true } };
};

/**
 * conversations of ./claude, answered as streams: a marker in the first message
 * picks the list of turns, and each server gets them in order.
 */
export function chats(
	t: Scenario,
	scripts: Record<string, Turn[]>,
	host: string | RegExp = CLAUDE_HOST
) {
	const counts = new Map<string, number>();
	const requests: { side: string; key: string; request: ModelRequest }[] = [];
	t.mock(host, async (call) => {
		const request = JSON.parse(Buffer.from(call.body, 'latin1').toString('utf8')) as ModelRequest;
		const first = JSON.stringify(request.messages[0]);
		const key = Object.keys(scripts).find((marker) => first.includes(marker)) ?? '';
		const n = counts.get(`${call.side} ${key}`) ?? 0;
		counts.set(`${call.side} ${key}`, n + 1);
		requests.push({ side: call.side, key, request });
		const turn = scripts[key]?.[n];
		const reply = await answer(
			turn ?? { error: 400, message: 'unscripted' },
			request,
			call.side,
			n
		);
		const message = reply.json as { type?: string } | undefined;
		return message?.type === 'message' ? eventStream(streamed(message)) : reply;
	});
	return requests;
}

/** Waits until the user has no queued or running run and nothing left to start. */
export const idle = (t: Scenario, user: User, runs = 1) =>
	t.until(
		`the runs pause or end (${runs})`,
		`SELECT 1 WHERE (SELECT count(*) FROM chat_runs WHERE user_id = $1) >= $2
		 AND NOT EXISTS (SELECT 1 FROM chat_runs WHERE user_id = $1 AND status IN ('queued', 'running'))
		 AND NOT EXISTS (SELECT 1 FROM chat_queued_messages WHERE user_id = $1 AND hold_reason IS NULL
		   AND NOT EXISTS (SELECT 1 FROM chat_runs r WHERE r.user_id = $1 AND r.status = 'awaiting_confirmation'))`,
		[user.id, runs]
	);

export async function conversation(t: Scenario, user: User, name = 'c') {
	const id = t.id(`conversation-${name}-${user.id}`);
	await t.req(user, 'POST', '/api/chat/conversations', { body: { id }, status: 201, note: name });
	const path = `/api/chat/conversations/${id}`;
	return {
		id,
		path,
		send: (
			message: string,
			text: string,
			body: Record<string, unknown> = {},
			status = 202,
			queue = false,
			options: RequestOptions = {}
		) =>
			t.req(user, 'POST', `${path}/${queue ? 'queue' : 'messages'}`, {
				body: { id: t.id(`message-${message}-${user.id}`), text, ...body },
				status,
				note: `${name}: ${message}`,
				...options
			}),
		detail: (note = name) => t.req(user, 'GET', path, { note }),
		events: (note = name, query: Record<string, number> = {}) =>
			t.req(user, 'GET', `${path}/events`, { query, note })
	};
}

/** An assistant turn that stays open after the first `count` events until release(). */
export function held(content: any[], count: number, options: { stop?: string } = {}) {
	const go = Promise.withResolvers<void>();
	const arrived = Promise.withResolvers<void>();
	let asked = 0;
	const events = streamed({
		id: 'msg_held',
		type: 'message',
		role: 'assistant',
		model: 'claude-opus-5-5',
		content,
		stop_reason: options.stop ?? 'end_turn',
		stop_sequence: null,
		usage: { input_tokens: 1000, output_tokens: 200 }
	});
	return {
		turn: (): Turn => {
			if (++asked === 2) arrived.resolve();
			const encoder = new TextEncoder();
			let hungUp = false;
			const body = new ReadableStream<Uint8Array>({
				async start(controller) {
					controller.enqueue(encoder.encode(sse(events.slice(0, count))));
					await go.promise;
					if (hungUp) return;
					controller.enqueue(encoder.encode(sse(events.slice(count))));
					controller.close();
				},
				cancel() {
					hungUp = true;
				}
			});
			return { raw: { ...eventStream([]), body: body as unknown as Uint8Array } };
		},
		arrived: arrived.promise,
		release: () => go.resolve()
	};
}

/**
 * Reads the event stream of both servers until `until` says it has seen enough, or it
 * ends, and compares what arrived.
 */
export async function readStream(
	t: Scenario,
	user: User,
	path: string,
	until: (text: string) => boolean,
	options: { headers?: Record<string, string>; during?: () => Promise<unknown>; note?: string } = {}
) {
	const open = await Promise.all(
		(['ts', 'go'] as const).map(async (side) => {
			const abort = new AbortController();
			const response = await fetch(t.url(side) + path, {
				headers: {
					authorization: `Bearer ${user.token}`,
					accept: 'text/event-stream',
					'x-forwarded-for': t.ip,
					...options.headers
				},
				signal: AbortSignal.any([abort.signal, AbortSignal.timeout(45_000)])
			});
			return { response, abort, reader: response.body!.getReader() };
		})
	);
	const during = options.during?.();
	const read = await Promise.all(
		open.map(async ({ response, abort, reader }) => {
			const decoder = new TextDecoder();
			let text = '';
			try {
				while (!until(text)) {
					const { value, done } = await reader.read();
					if (done) break;
					text += decoder.decode(value, { stream: true });
				}
			} catch (error) {
				text += `[${(error as Error).name}]`;
			}
			abort.abort();
			const headers = ['content-type', 'cache-control', 'x-accel-buffering'].map(
				(name) => `${name}: ${response.headers.get(name)}`
			);
			return { status: response.status, headers, text };
		})
	);
	await during;
	const note = `stream ${path}${options.note ? ` (${options.note})` : ''}`;
	t.same(`${note}: head`, [read[0].status, read[0].headers], [read[1].status, read[1].headers]);
	// A keep-alive may fall anywhere between two events.
	t.same(note, read[0].text.split('\n\n'), read[1].text.split('\n\n'));
	return read[0].text;
}
