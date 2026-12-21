import * as Sentry from '@sentry/sveltekit';
import { ChatStreamIdleError } from './errors';
import type { ChatEvent } from './types';

/** What the stream carries before it is decoded: `retry`, a comment line, or one event. */
export type SseItem =
	| { kind: 'retry'; millis: number }
	| { kind: 'heartbeat' }
	| { kind: 'message'; id: string | null; event: string | null; data: string };

/**
 * An incremental reader of the `text/event-stream` format: lines end in CRLF, LF or CR, a blank
 * line ends a message, `data` lines join with a newline, a line starting with a colon is a
 * comment (the server's `: ping`), and an `event` without data is not delivered.
 */
export class SseParser {
	private line = '';
	private data: string[] = [];
	private event: string | null = null;
	private id: string | null = null;
	private skipLineFeed = false;
	private atStart = true;

	push(chunk: string): SseItem[] {
		const items: SseItem[] = [];
		let text = chunk;
		if (this.atStart && text.length > 0) {
			this.atStart = false;
			if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
		}
		for (const char of text) {
			if (this.skipLineFeed) {
				this.skipLineFeed = false;
				if (char === '\n') continue;
			}
			if (char === '\r' || char === '\n') {
				this.skipLineFeed = char === '\r';
				const item = this.endLine();
				if (item) items.push(item);
			} else {
				this.line += char;
			}
		}
		return items;
	}

	private endLine(): SseItem | null {
		const line = this.line;
		this.line = '';
		if (line === '') return this.dispatch();
		if (line.startsWith(':')) return { kind: 'heartbeat' };
		const colon = line.indexOf(':');
		const field = colon === -1 ? line : line.slice(0, colon);
		let value = colon === -1 ? '' : line.slice(colon + 1);
		if (value.startsWith(' ')) value = value.slice(1);
		switch (field) {
			case 'data':
				this.data.push(value);
				break;
			case 'event':
				this.event = value;
				break;
			case 'id':
				if (!value.includes('\0')) this.id = value;
				break;
			case 'retry':
				if (/^\d+$/.test(value)) return { kind: 'retry', millis: Number(value) };
				break;
		}
		return null;
	}

	private dispatch(): SseItem | null {
		const message: SseItem | null =
			this.data.length > 0
				? { kind: 'message', id: this.id, event: this.event, data: this.data.join('\n') }
				: null;
		this.data = [];
		this.event = null;
		return message;
	}
}

/** What a followed conversation receives, decoded. */
export type StreamItem =
	| { kind: 'opened' }
	| { kind: 'heartbeat' }
	| { kind: 'retry'; millis: number }
	| { kind: 'event'; event: ChatEvent }
	| { kind: 'malformed'; seq: number | null; cause: unknown };

/** Decodes the `data` of one message; an event that cannot be read still says its seq if it has one. */
export function decodeChatEvent(data: string): StreamItem {
	try {
		const parsed: unknown = JSON.parse(data);
		if (parsed && typeof parsed === 'object') {
			const { seq, type } = parsed as { seq?: unknown; type?: unknown };
			if (typeof seq === 'number' && Number.isInteger(seq) && typeof type === 'string') {
				return { kind: 'event', event: parsed as ChatEvent };
			}
			return {
				kind: 'malformed',
				seq: typeof seq === 'number' && Number.isInteger(seq) ? seq : null,
				cause: new Error('Chat event without seq or type')
			};
		}
		return { kind: 'malformed', seq: null, cause: new Error('Chat event is not an object') };
	} catch (cause) {
		return { kind: 'malformed', seq: null, cause };
	}
}

export function itemOf(item: SseItem): StreamItem {
	if (item.kind === 'message') return decodeChatEvent(item.data);
	return item;
}

/**
 * Reads an event stream to its end, decoded. Nothing for `idleMs` (the server pings every 20
 * seconds, so 45 is a stalled connection) ends it with `ChatStreamIdleError`; aborting the
 * signal ends it quietly.
 */
export async function* readEventStream(
	body: ReadableStream<Uint8Array>,
	options: { idleMs: number; signal?: AbortSignal }
): AsyncGenerator<StreamItem> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	const parser = new SseParser();
	try {
		for (;;) {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const idle = new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new ChatStreamIdleError()), options.idleMs);
			});
			let read: Awaited<ReturnType<typeof reader.read>>;
			try {
				read = await Promise.race([reader.read(), idle]);
			} finally {
				clearTimeout(timer);
			}
			if (read.done) {
				for (const item of parser.push(decoder.decode())) yield itemOf(item);
				return;
			}
			for (const item of parser.push(decoder.decode(read.value, { stream: true }))) {
				yield itemOf(item);
			}
		}
	} catch (error) {
		if (options.signal?.aborted) return;
		throw error;
	} finally {
		reader.cancel().catch((cause: unknown) => {
			Sentry.addBreadcrumb({
				category: 'chat',
				level: 'info',
				message: 'Chat event stream already closed',
				data: { reason: cause instanceof Error ? cause.message : String(cause) }
			});
		});
	}
}
