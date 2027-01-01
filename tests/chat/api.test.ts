import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

const reloadForUpdate = vi.hoisted(() => vi.fn(async () => undefined));
const addBreadcrumb = vi.hoisted(() => vi.fn());

vi.mock('@sentry/sveltekit', () => ({ addBreadcrumb }));

vi.mock('$lib/utils/client-version', () => ({
	applyClientVersionHeaders: (headers: Headers) => {
		headers.set('X-Client-Platform', 'web');
		return headers;
	},
	isUpdateRequired: (response: Response) => response.status === 426,
	reloadForUpdate
}));

import { chatApi, chatEventSource } from '$lib/chat/api';
import { ChatApiError } from '$lib/chat/errors';
import type { StreamItem } from '$lib/chat/sse';

const json = (body: unknown, init: ResponseInit = {}) =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
		...init
	});

let fetchMock: Mock<typeof fetch>;

const answer = (make: () => Response) =>
	fetchMock.mockImplementation(() => Promise.resolve(make()));

const lastCall = () => {
	const [path, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
	return { path, init, headers: new Headers(init.headers) };
};

beforeEach(() => {
	fetchMock = vi.fn<typeof fetch>();
	vi.stubGlobal('fetch', fetchMock);
	reloadForUpdate.mockClear();
	addBreadcrumb.mockClear();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('chatApi requests', () => {
	it('lists conversations with limit and offset and sends no idempotency key', async () => {
		answer(() => json({ conversations: [], total: 0 }));
		await expect(chatApi.listConversations(100, 100)).resolves.toEqual({
			conversations: [],
			total: 0
		});
		const { path, init, headers } = lastCall();
		expect(path).toBe('/api/chat/conversations?limit=100&offset=100');
		expect(init.method).toBe('GET');
		expect(headers.get('Accept')).toBe('application/json');
		expect(headers.get('X-Client-Platform')).toBe('web');
		expect(headers.has('Idempotency-Key')).toBe(false);
		expect(init.body).toBeUndefined();
	});

	it('creates a conversation under the id the client chose', async () => {
		answer(() => json({ conversation: { id: 'a' } }, { status: 201 }));
		await chatApi.createConversation('a');
		expect(lastCall().init.method).toBe('POST');
		expect(JSON.parse(lastCall().init.body as string)).toEqual({ id: 'a' });
		await chatApi.createConversation('a', 'Titel');
		expect(JSON.parse(lastCall().init.body as string)).toEqual({ id: 'a', title: 'Titel' });
		expect(lastCall().headers.get('Content-Type')).toBe('application/json');
		expect(lastCall().headers.has('Idempotency-Key')).toBe(false);
	});

	it('reads, renames and deletes one conversation', async () => {
		answer(() => json({ conversation: { id: 'a' } }));
		await chatApi.getConversation('a');
		expect(lastCall().path).toBe('/api/chat/conversations/a');
		await chatApi.renameConversation('a', null);
		expect(lastCall().init.method).toBe('PATCH');
		expect(JSON.parse(lastCall().init.body as string)).toEqual({ title: null });
		answer(() => new Response(null, { status: 204 }));
		await expect(chatApi.deleteConversation('a')).resolves.toBeUndefined();
		expect(lastCall().init.method).toBe('DELETE');
	});

	it('sends a message with its id, photos and context', async () => {
		answer(() => json({ message: {}, run: {}, seq: 1 }, { status: 202 }));
		await chatApi.sendMessage('c', {
			id: 'm',
			text: 'hi',
			imageFilenames: ['x.webp'],
			context: { date: '2026-12-19', timezone: 'Europe/Zurich', locale: 'de' }
		});
		const { path, init, headers } = lastCall();
		expect(path).toBe('/api/chat/conversations/c/messages');
		expect(JSON.parse(init.body as string)).toEqual({
			id: 'm',
			text: 'hi',
			imageFilenames: ['x.webp'],
			context: { date: '2026-12-19', timezone: 'Europe/Zurich', locale: 'de' }
		});
		expect(headers.has('Idempotency-Key')).toBe(false);
	});

	it('queues a message under the same body as a sent one', async () => {
		answer(() => json({ queued: {}, message: null, run: null, seq: 2 }, { status: 202 }));
		await chatApi.queueMessage('c', { id: 'm', text: 'hi' });
		const { path, init, headers } = lastCall();
		expect(path).toBe('/api/chat/conversations/c/queue');
		expect(init.method).toBe('POST');
		expect(JSON.parse(init.body as string)).toEqual({ id: 'm', text: 'hi' });
		expect(headers.has('Idempotency-Key')).toBe(false);
	});

	it('removes a queued message', async () => {
		answer(() => new Response(null, { status: 204 }));
		await expect(chatApi.removeQueuedMessage('c', 'm')).resolves.toBeUndefined();
		expect(lastCall().path).toBe('/api/chat/conversations/c/queue/m');
		expect(lastCall().init.method).toBe('DELETE');
	});

	it('cancels a run and decides an action', async () => {
		answer(() => json({ run: {} }));
		await chatApi.cancelRun('r');
		expect(lastCall().path).toBe('/api/chat/runs/r/cancel');
		expect(lastCall().init.method).toBe('POST');
		await chatApi.decideAction('a', 'approve');
		expect(lastCall().path).toBe('/api/chat/actions/a');
		expect(JSON.parse(lastCall().init.body as string)).toEqual({ decision: 'approve' });
	});
});

describe('chatApi errors', () => {
	it('throws a ChatApiError with the body code and Retry-After', async () => {
		answer(() =>
			json(
				{ error: 'Too many', code: 'daily_limit_reached' },
				{ status: 429, headers: { 'Retry-After': '120', 'Content-Type': 'application/json' } }
			)
		);
		const error = await chatApi.sendMessage('c', { id: 'm', text: 'x' }).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ChatApiError);
		expect(error).toMatchObject({ status: 429, code: 'daily_limit_reached', retryAfter: 120 });
		expect((error as ChatApiError).message).toBe('Too many');
	});

	it('keeps the status when the body is empty, not JSON or not an object', async () => {
		for (const body of ['', '<html>', '42']) {
			answer(() => new Response(body, { status: 502 }));
			const error = await chatApi.getConversation('c').catch((e: unknown) => e);
			expect(error).toMatchObject({ status: 502, body: null, retryAfter: null });
			expect((error as ChatApiError).message).toBe('HTTP 502');
		}
		expect(addBreadcrumb).toHaveBeenCalledOnce();
		expect(addBreadcrumb.mock.calls[0][0]).toMatchObject({
			category: 'chat',
			data: { status: 502 }
		});
	});

	it('ignores a Retry-After that is a date', async () => {
		answer(
			() =>
				new Response('{}', {
					status: 429,
					headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }
				})
		);
		await expect(chatApi.getConversation('c')).rejects.toMatchObject({ retryAfter: null });
	});

	it('asks for an update on 426 and still reports the error', async () => {
		answer(() => json({ error: 'Update required' }, { status: 426 }));
		await expect(chatApi.listConversations(10)).rejects.toMatchObject({ status: 426 });
		expect(reloadForUpdate).toHaveBeenCalledOnce();
	});

	it('lets a network failure through as it is', async () => {
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(chatApi.listConversations(10)).rejects.toBeInstanceOf(TypeError);
	});
});

describe('chatEventSource', () => {
	const sse = (body: string, type = 'text/event-stream') =>
		new Response(body, { status: 200, headers: { 'Content-Type': type } });

	it('polls one page of JSON after a seq', async () => {
		const page = { events: [], nextAfter: 4, lastSeq: 4, hasMore: false, activeRun: null };
		answer(() => json(page));
		const abort = new AbortController();
		await expect(chatEventSource.poll('c', 4, abort.signal)).resolves.toEqual(page);
		const { path, headers, init } = lastCall();
		expect(path).toBe('/api/chat/conversations/c/events?after=4&limit=500');
		expect(headers.get('Accept')).toBe('application/json');
		expect(init.signal?.aborted).toBe(false);
		abort.abort();
		expect(init.signal?.aborted).toBe(true);
	});

	it('streams events after a seq and says when it opened', async () => {
		const event = { seq: 5, type: 'text_delta', createdAt: 'now', text: 'x' };
		answer(() => sse(`retry: 3000\n\nid: 5\ndata: ${JSON.stringify(event)}\n\n: ping\n\n`));
		const items: StreamItem[] = [];
		for await (const item of chatEventSource.stream('c', 4, new AbortController().signal)) {
			items.push(item);
		}
		expect(lastCall().path).toBe('/api/chat/conversations/c/events?after=4');
		expect(lastCall().headers.get('Accept')).toBe('text/event-stream');
		expect(items).toEqual([
			{ kind: 'opened' },
			{ kind: 'retry', millis: 3000 },
			{ kind: 'event', event },
			{ kind: 'heartbeat' }
		]);
	});

	it('refuses an answer that is not an event stream', async () => {
		answer(() => sse('<html>', 'text/html'));
		const stream = chatEventSource
			.stream('c', 0, new AbortController().signal)
			[Symbol.asyncIterator]();
		await expect(stream.next()).rejects.toThrow('text/html');
	});

	it('throws the server error of a refused stream', async () => {
		answer(() => json({ error: 'gone', code: 'conversation_not_found' }, { status: 404 }));
		const stream = chatEventSource
			.stream('c', 0, new AbortController().signal)
			[Symbol.asyncIterator]();
		await expect(stream.next()).rejects.toMatchObject({ status: 404 });
	});
});
