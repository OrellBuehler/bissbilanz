import { describe, expect, it } from 'vitest';
import { ChatApiError } from '$lib/chat/errors';
import {
	ChatEventFollower,
	POLLING_KEPT_MS,
	STREAM_FAILURES_BEFORE_POLLING,
	backoffMillis,
	sleep,
	type ChatEventSource,
	type ChatFeedItem
} from '$lib/chat/follower';
import type { StreamItem } from '$lib/chat/sse';
import type { ChatEvent, ChatEventsPage, ChatRun } from '$lib/chat/types';

const event = (seq: number): ChatEvent => ({
	seq,
	type: 'text_delta',
	createdAt: '2026-12-19T10:00:00Z'
});

const run = (status: string): ChatRun =>
	({ id: 'run', status, startedAt: '2026-12-19T10:00:00Z' }) as ChatRun;

const page = (overrides: Partial<ChatEventsPage> = {}): ChatEventsPage => ({
	events: [],
	nextAfter: 0,
	lastSeq: 0,
	hasMore: false,
	activeRun: null,
	...overrides
});

type Attempt = StreamItem[] | Error;

const streamOf = (attempts: Attempt[], calls: number[] = []) =>
	async function* (_id: string, after: number, signal: AbortSignal): AsyncGenerator<StreamItem> {
		calls.push(after);
		const attempt = attempts.shift();
		if (!attempt) {
			await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
			return;
		}
		if (attempt instanceof Error) throw attempt;
		for (const item of attempt) yield item;
	};

const harness = (source: Partial<ChatEventSource>, options: { now?: () => number } = {}) => {
	const waits: number[] = [];
	const abort = new AbortController();
	const follower = new ChatEventFollower(
		{
			stream: source.stream ?? streamOf([]),
			poll: source.poll ?? (async () => page())
		},
		async (millis) => {
			waits.push(millis);
		},
		options.now
	);
	return { follower, waits, abort };
};

const take = async (
	feed: AsyncGenerator<ChatFeedItem>,
	count: number,
	abort: AbortController
): Promise<ChatFeedItem[]> => {
	const items: ChatFeedItem[] = [];
	for await (const item of feed) {
		items.push(item);
		if (items.length >= count) abort.abort();
	}
	return items;
};

describe('backoffMillis', () => {
	it('starts at 3 s, doubles and stops at 30 s', () => {
		expect([1, 2, 3, 4, 5, 6, 20].map(backoffMillis)).toEqual([
			3000, 6000, 12000, 24000, 30000, 30000, 30000
		]);
		expect(backoffMillis(0)).toBe(3000);
	});
});

describe('sleep', () => {
	it('resolves at once when the signal is already aborted', async () => {
		const abort = new AbortController();
		abort.abort();
		await sleep(60_000, abort.signal);
	});

	it('resolves when the signal aborts while waiting', async () => {
		const abort = new AbortController();
		const waiting = sleep(60_000, abort.signal);
		abort.abort();
		await waiting;
	});

	it('resolves after the time', async () => {
		await sleep(5, new AbortController().signal);
	});
});

describe('ChatEventFollower streaming', () => {
	it('announces the live connection once something arrives and passes events on', async () => {
		const calls: number[] = [];
		const { follower, abort } = harness({
			stream: streamOf(
				[[{ kind: 'opened' }, { kind: 'heartbeat' }, { kind: 'event', event: event(5) }]],
				calls
			)
		});
		const items = await take(
			follower.follow('c', () => 4, abort.signal),
			2,
			abort
		);
		expect(items).toEqual([
			{ kind: 'connection', state: 'live' },
			{ kind: 'event', event: event(5) }
		]);
		expect(calls).toEqual([4]);
	});

	it('passes malformed events on and reconnects with the newest seq after the stream ends', async () => {
		let applied = 0;
		const calls: number[] = [];
		const { follower, waits, abort } = harness({
			stream: streamOf(
				[
					[
						{ kind: 'retry', millis: 1234 },
						{ kind: 'event', event: event(1) },
						{ kind: 'malformed', seq: 2, cause: new Error('bad') }
					],
					[{ kind: 'event', event: event(3) }]
				],
				calls
			)
		});
		const feed = follower.follow('c', () => applied, abort.signal);
		const seen: ChatFeedItem[] = [];
		for await (const item of feed) {
			seen.push(item);
			if (item.kind === 'event') applied = item.event.seq;
			if (item.kind === 'event' && item.event.seq === 3) abort.abort();
		}
		expect(seen.map((item) => item.kind)).toEqual([
			'connection',
			'event',
			'malformed',
			'connection',
			'event'
		]);
		expect(calls).toEqual([0, 1]);
		expect(waits).toEqual([1234]);
	});

	it('does not count an opened stream without a body as working', async () => {
		const { follower, waits, abort } = harness({
			stream: streamOf([[{ kind: 'opened' }], [{ kind: 'opened' }], [{ kind: 'opened' }]])
		});
		const feed = follower.follow('c', () => 0, abort.signal);
		const seen: ChatFeedItem[] = [];
		const stop = setTimeout(() => abort.abort(), 20);
		for await (const item of feed) seen.push(item);
		clearTimeout(stop);
		expect(seen).toEqual([]);
		expect(waits.slice(0, 3)).toEqual([3000, 3000, 3000]);
	});

	it('reconnects with a growing pause after errors and then polls', async () => {
		const failures = Array.from(
			{ length: STREAM_FAILURES_BEFORE_POLLING },
			() => new TypeError('x')
		);
		const { follower, waits, abort } = harness({
			stream: streamOf([...failures]),
			poll: async () => page({ nextAfter: 2, lastSeq: 2, events: [event(2)] })
		});
		const items = await take(
			follower.follow('c', () => 0, abort.signal),
			5,
			abort
		);
		expect(items.map((item) => (item.kind === 'connection' ? item.state : item.kind))).toEqual([
			'reconnecting',
			'reconnecting',
			'polling',
			'event',
			'polled'
		]);
		expect(waits.slice(0, 3)).toEqual([3000, 6000, 12000]);
	});

	it('follows Retry-After on a 429 without counting a failure', async () => {
		const limited = new ChatApiError(429, null, 7);
		const { follower, waits, abort } = harness({
			stream: streamOf([limited, limited, limited, limited, [{ kind: 'heartbeat' }]])
		});
		const items = await take(
			follower.follow('c', () => 0, abort.signal),
			5,
			abort
		);
		expect(items.map((item) => (item.kind === 'connection' ? item.state : item.kind))).toEqual([
			'reconnecting',
			'reconnecting',
			'reconnecting',
			'reconnecting',
			'live'
		]);
		expect(waits.slice(0, 4)).toEqual([7000, 7000, 7000, 7000]);
	});

	it('throws an error a retry cannot fix', async () => {
		const { follower, abort } = harness({
			stream: streamOf([
				new ChatApiError(404, { error: 'gone', code: 'conversation_missing' }, null)
			])
		});
		await expect(
			take(
				follower.follow('c', () => 0, abort.signal),
				5,
				abort
			)
		).rejects.toMatchObject({
			status: 404
		});
	});

	it('ends quietly when the signal aborts during an error', async () => {
		const abort = new AbortController();
		const { follower } = harness({
			stream: (): AsyncIterable<StreamItem> => ({
				[Symbol.asyncIterator]: () => ({
					next: () => {
						abort.abort();
						return Promise.reject(new DOMException('aborted', 'AbortError'));
					}
				})
			})
		});
		const items: ChatFeedItem[] = [];
		for await (const item of follower.follow('c', () => 0, abort.signal)) items.push(item);
		expect(items).toEqual([]);
	});

	it('starts polling for later follows after the stream failed, for ten minutes', async () => {
		let clock = 1_000;
		const failures = Array.from(
			{ length: STREAM_FAILURES_BEFORE_POLLING },
			() => new TypeError('x')
		);
		const { follower, abort } = harness(
			{ stream: streamOf([...failures, [{ kind: 'heartbeat' }]]) },
			{ now: () => clock }
		);
		await take(
			follower.follow('c', () => 0, abort.signal),
			4,
			abort
		);

		clock += POLLING_KEPT_MS - 1;
		const second = new AbortController();
		const early = await take(
			follower.follow('c', () => 0, second.signal),
			1,
			second
		);
		expect(early).toEqual([{ kind: 'connection', state: 'polling' }]);

		clock += 2;
		const third = new AbortController();
		const late = await take(
			follower.follow('c', () => 0, third.signal),
			1,
			third
		);
		expect(late).toEqual([{ kind: 'connection', state: 'live' }]);
	});
});

describe('ChatEventFollower polling', () => {
	const pollingFollower = (poll: ChatEventSource['poll']) => {
		const stream = streamOf(
			Array.from({ length: STREAM_FAILURES_BEFORE_POLLING }, () => new TypeError('x'))
		);
		return harness({ stream, poll });
	};

	const afterPolling = (items: ChatFeedItem[]) => items.slice(STREAM_FAILURES_BEFORE_POLLING);

	it('keeps asking while more events exist and reports the run once caught up', async () => {
		const afters: number[] = [];
		const pages = [
			page({ events: [event(1)], nextAfter: 1, lastSeq: 2, hasMore: true }),
			page({ events: [event(2)], nextAfter: 2, lastSeq: 2, activeRun: run('running') })
		];
		const { follower, waits, abort } = pollingFollower(async (_id, after) => {
			afters.push(after);
			return pages.shift() ?? page({ nextAfter: 2, lastSeq: 2, activeRun: run('running') });
		});
		const items = await take(
			follower.follow('c', () => 0, abort.signal),
			6,
			abort
		);
		expect(afterPolling(items)).toEqual([
			{ kind: 'event', event: event(1) },
			{ kind: 'event', event: event(2) },
			{ kind: 'polled', activeRun: run('running') }
		]);
		expect(afters.slice(0, 2)).toEqual([0, 1]);
		expect(waits.at(-1)).toBe(1500);
	});

	it('polls slowly while no run works', async () => {
		const { follower, waits, abort } = pollingFollower(async () => page());
		await take(
			follower.follow('c', () => 0, abort.signal),
			4,
			abort
		);
		expect(waits.at(-1)).toBe(30_000);
	});

	it('polls fast without a run while a queued message waits for its turn', async () => {
		const { follower, waits, abort } = pollingFollower(async () => page());
		await take(
			follower.follow(
				'c',
				() => 0,
				abort.signal,
				() => true
			),
			4,
			abort
		);
		expect(waits.at(-1)).toBe(1500);
	});

	it('polls again soon when events newer than the page exist, at most three times', async () => {
		const { follower, waits, abort } = pollingFollower(async () =>
			page({ nextAfter: 1, lastSeq: 9, events: [event(1)] })
		);
		const items = await take(
			follower.follow('c', () => 0, abort.signal),
			8,
			abort
		);
		expect(waits.filter((wait) => wait === 250)).toHaveLength(3);
		expect(afterPolling(items).some((item) => item.kind === 'polled')).toBe(true);
	});

	it('backs off after a failed poll and throws a permanent one', async () => {
		let calls = 0;
		const { follower, waits, abort } = pollingFollower(async () => {
			calls++;
			if (calls === 1) throw new TypeError('offline');
			if (calls === 2) throw new ChatApiError(429, null, 4);
			return page();
		});
		await take(
			follower.follow('c', () => 0, abort.signal),
			4,
			abort
		);
		expect(waits.slice(3, 5)).toEqual([3000, 4000]);

		const permanent = pollingFollower(async () => {
			throw new ChatApiError(401, null, null);
		});
		await expect(
			take(
				permanent.follower.follow('c', () => 0, permanent.abort.signal),
				8,
				permanent.abort
			)
		).rejects.toMatchObject({ status: 401 });
	});

	it('ends quietly when a poll fails because the signal aborted', async () => {
		const abort = new AbortController();
		const { follower } = harness({
			stream: streamOf(
				Array.from({ length: STREAM_FAILURES_BEFORE_POLLING }, () => new TypeError('x'))
			),
			poll: async () => {
				abort.abort();
				throw new DOMException('aborted', 'AbortError');
			}
		});
		const items: ChatFeedItem[] = [];
		for await (const item of follower.follow('c', () => 0, abort.signal)) items.push(item);
		expect(items.at(-1)).toEqual({ kind: 'connection', state: 'polling' });
	});
});
