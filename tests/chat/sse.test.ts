import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStreamIdleError } from '$lib/chat/errors';
import { SseParser, decodeChatEvent, readEventStream, type StreamItem } from '$lib/chat/sse';

const eventJson = (seq: number, extra: Record<string, unknown> = {}) =>
	JSON.stringify({ seq, type: 'text_delta', createdAt: '2026-12-19T10:00:00Z', ...extra });

const bodyOf = (chunks: string[]): ReadableStream<Uint8Array> => {
	const encoder = new TextEncoder();
	return new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		}
	});
};

const collect = async (stream: AsyncGenerator<StreamItem>): Promise<StreamItem[]> => {
	const items: StreamItem[] = [];
	for await (const item of stream) items.push(item);
	return items;
};

describe('SseParser', () => {
	it('delivers a message at its blank line', () => {
		const parser = new SseParser();
		expect(parser.push('id: 3\nevent: text_delta\ndata: {"a":1}\n')).toEqual([]);
		expect(parser.push('\n')).toEqual([
			{ kind: 'message', id: '3', event: 'text_delta', data: '{"a":1}' }
		]);
	});

	it('joins data lines with a newline and drops one leading space', () => {
		const items = new SseParser().push('data: one\ndata:  two\ndata:three\n\n');
		expect(items).toEqual([{ kind: 'message', id: null, event: null, data: 'one\n two\nthree' }]);
	});

	it('reads CRLF, CR and LF line ends, also split across chunks', () => {
		const parser = new SseParser();
		expect(parser.push('data: a\r')).toEqual([]);
		expect(parser.push('\n\r\ndata: b\r\rdata: c\n\n')).toEqual([
			{ kind: 'message', id: null, event: null, data: 'a' },
			{ kind: 'message', id: null, event: null, data: 'b' },
			{ kind: 'message', id: null, event: null, data: 'c' }
		]);
	});

	it('reports comments as heartbeats and reads retry', () => {
		const items = new SseParser().push(': ping\nretry: 5000\n\n');
		expect(items).toEqual([{ kind: 'heartbeat' }, { kind: 'retry', millis: 5000 }]);
	});

	it('ignores a retry that is not a number and an id with a NUL', () => {
		const items = new SseParser().push('retry: soon\nid: a\0b\ndata: x\n\n');
		expect(items).toEqual([{ kind: 'message', id: null, event: null, data: 'x' }]);
	});

	it('does not deliver an event without data and starts the next message clean', () => {
		const items = new SseParser().push('event: lone\n\ndata: next\n\n');
		expect(items).toEqual([{ kind: 'message', id: null, event: null, data: 'next' }]);
	});

	it('treats a line without a colon as a field with an empty value', () => {
		const items = new SseParser().push('data\n\n');
		expect(items).toEqual([{ kind: 'message', id: null, event: null, data: '' }]);
	});

	it('drops a leading byte order mark', () => {
		const items = new SseParser().push('\uFEFFdata: x\n\n');
		expect(items).toEqual([{ kind: 'message', id: null, event: null, data: 'x' }]);
	});

	it('ignores unknown fields', () => {
		expect(new SseParser().push('foo: bar\n\n')).toEqual([]);
	});
});

describe('decodeChatEvent', () => {
	it('decodes an event with a seq and a type', () => {
		const item = decodeChatEvent(eventJson(4, { delta: 'x' }));
		expect(item).toMatchObject({ kind: 'event', event: { seq: 4, type: 'text_delta' } });
	});

	it('reports a body that is not JSON as malformed without a seq', () => {
		expect(decodeChatEvent('{nope')).toMatchObject({ kind: 'malformed', seq: null });
	});

	it('keeps the seq of an event that lacks its type', () => {
		expect(decodeChatEvent('{"seq":7}')).toMatchObject({ kind: 'malformed', seq: 7 });
	});

	it('reports a value that is not an object', () => {
		expect(decodeChatEvent('12')).toMatchObject({ kind: 'malformed', seq: null });
		expect(decodeChatEvent('null')).toMatchObject({ kind: 'malformed', seq: null });
	});

	it('does not trust a fractional seq', () => {
		expect(decodeChatEvent('{"seq":1.5,"type":"x"}')).toMatchObject({
			kind: 'malformed',
			seq: null
		});
	});
});

describe('readEventStream', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('decodes events, heartbeats and retry across chunk boundaries', async () => {
		const first = `id: 1\ndata: ${eventJson(1)}\n\n`;
		const second = `: ping\nretry: 4000\nid: 2\ndata: ${eventJson(2)}\n\n`;
		const cut = Math.floor(second.length / 2);
		const items = await collect(
			readEventStream(bodyOf([first, second.slice(0, cut), second.slice(cut)]), { idleMs: 1000 })
		);
		expect(items.map((item) => item.kind)).toEqual(['event', 'heartbeat', 'retry', 'event']);
	});

	it('reads multi-byte characters split between chunks', async () => {
		const bytes = new TextEncoder().encode(`data: ${eventJson(1, { delta: 'Käse' })}\n\n`);
		const cut = bytes.indexOf(0xc3) + 1;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(bytes.slice(0, cut));
				controller.enqueue(bytes.slice(cut));
				controller.close();
			}
		});
		const items = await collect(readEventStream(stream, { idleMs: 1000 }));
		expect(items[0]).toMatchObject({ kind: 'event', event: { delta: 'Käse' } });
	});

	it('ends with ChatStreamIdleError when nothing arrives within the idle time', async () => {
		vi.useFakeTimers();
		const stream = new ReadableStream<Uint8Array>({ start() {} });
		const result = collect(readEventStream(stream, { idleMs: 45_000 })).then(
			() => null,
			(error: unknown) => error
		);
		await vi.advanceTimersByTimeAsync(45_001);
		expect(await result).toBeInstanceOf(ChatStreamIdleError);
	});

	it('resets the idle timer with every chunk', async () => {
		vi.useFakeTimers();
		let controller!: ReadableStreamDefaultController<Uint8Array>;
		const stream = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			}
		});
		const encoder = new TextEncoder();
		const seen: StreamItem[] = [];
		const result = (async () => {
			for await (const item of readEventStream(stream, { idleMs: 45_000 })) seen.push(item);
		})().then(
			() => null,
			(error: unknown) => error
		);
		await vi.advanceTimersByTimeAsync(40_000);
		controller.enqueue(encoder.encode(': ping\n'));
		await vi.advanceTimersByTimeAsync(40_000);
		expect(seen).toEqual([{ kind: 'heartbeat' }]);
		await vi.advanceTimersByTimeAsync(6_000);
		expect(await result).toBeInstanceOf(ChatStreamIdleError);
	});

	it('ends quietly when the signal aborts the stream', async () => {
		const abort = new AbortController();
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				abort.signal.addEventListener('abort', () =>
					controller.error(new DOMException('aborted', 'AbortError'))
				);
			}
		});
		const result = collect(readEventStream(stream, { idleMs: 45_000, signal: abort.signal }));
		abort.abort();
		expect(await result).toEqual([]);
	});

	it('rethrows a read failure that is not an abort', async () => {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.error(new TypeError('network'));
			}
		});
		await expect(collect(readEventStream(stream, { idleMs: 1000 }))).rejects.toThrow('network');
	});
});
