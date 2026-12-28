import { CLAUDE_HOST, CLAUDE_PROFILE, answer, type ModelRequest, type Turn } from './claude';
import type { Scenario, User } from './scenario';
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

/**
 * conversations of ./claude, answered as streams: a marker in the first message
 * picks the list of turns, and each server gets them in order.
 */
export function chats(t: Scenario, scripts: Record<string, Turn[]>) {
	const counts = new Map<string, number>();
	const requests: { side: string; key: string; request: ModelRequest }[] = [];
	t.mock(CLAUDE_HOST, async (call) => {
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
		'the runs pause or end',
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
			queue = false
		) =>
			t.req(user, 'POST', `${path}/${queue ? 'queue' : 'messages'}`, {
				body: { id: t.id(`message-${message}-${user.id}`), text, ...body },
				status,
				note: `${name}: ${message}`
			}),
		detail: (note = name) => t.req(user, 'GET', path, { note }),
		events: (note = name, query: Record<string, number> = {}) =>
			t.req(user, 'GET', `${path}/events`, { query, note })
	};
}
