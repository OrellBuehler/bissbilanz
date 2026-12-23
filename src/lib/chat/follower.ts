import { ChatApiError, isPermanentFailure } from './errors';
import type { StreamItem } from './sse';
import { isWorkingRun, type ChatEvent, type ChatEventsPage, type ChatRun } from './types';

/** Both forms of a conversation's events endpoint. */
export type ChatEventSource = {
	stream(conversationId: string, after: number, signal: AbortSignal): AsyncIterable<StreamItem>;
	poll(conversationId: string, after: number, signal: AbortSignal): Promise<ChatEventsPage>;
};

export type ChatConnection = 'live' | 'reconnecting' | 'polling';

export type ChatFeedItem =
	| { kind: 'event'; event: ChatEvent }
	| { kind: 'malformed'; seq: number | null; cause: unknown }
	| { kind: 'polled'; activeRun: ChatRun | null }
	| { kind: 'connection'; state: ChatConnection };

export const DEFAULT_RECONNECT_MS = 3_000;
export const MAX_BACKOFF_MS = 30_000;
export const STREAM_FAILURES_BEFORE_POLLING = 3;
export const POLL_WORKING_MS = 1_500;
export const POLL_IDLE_MS = 30_000;
export const POLL_CATCH_UP_MS = 250;
export const MAX_CATCH_UPS = 3;
export const POLLING_KEPT_MS = 10 * 60_000;

export const backoffMillis = (failures: number): number => {
	const doublings = Math.min(Math.max(failures - 1, 0), 4);
	return Math.min(DEFAULT_RECONNECT_MS * 2 ** doublings, MAX_BACKOFF_MS);
};

const retryAfterMillis = (error: unknown): number | null =>
	error instanceof ChatApiError && error.status === 429 && error.retryAfter !== null
		? error.retryAfter * 1000
		: null;

export const sleep = (millis: number, signal: AbortSignal): Promise<void> =>
	new Promise((resolve) => {
		if (signal.aborted) {
			resolve();
			return;
		}
		const done = () => {
			clearTimeout(timer);
			signal.removeEventListener('abort', done);
			resolve();
		};
		const timer = setTimeout(done, millis);
		signal.addEventListener('abort', done, { once: true });
	});

/**
 * Follows one conversation's events until the signal aborts: the SSE stream, reconnected with
 * the last applied seq after it ends or breaks, backing off from 3 s doubling to 30 s on
 * errors. After `STREAM_FAILURES_BEFORE_POLLING` failed attempts in a row it falls back to
 * polling the JSON form, and later follows of the same follower start out polling for ten
 * minutes. An attempt only counts as working once something came through the body (an event or
 * the heartbeat): a proxy that sends the headers but holds the body back would otherwise
 * reconnect forever. An error a retry cannot fix (signed out, the conversation is gone,
 * another 4xx) ends the follow with that error.
 */
export class ChatEventFollower {
	private pollUntil = 0;

	constructor(
		private readonly source: ChatEventSource,
		private readonly wait: (millis: number, signal: AbortSignal) => Promise<void> = sleep,
		private readonly now: () => number = Date.now
	) {}

	async *follow(
		conversationId: string,
		after: () => number,
		signal: AbortSignal,
		queueWaits: () => boolean = () => false
	): AsyncGenerator<ChatFeedItem> {
		let failures = 0;
		let reconnectMillis = DEFAULT_RECONNECT_MS;
		let polling = this.now() < this.pollUntil;
		let pollAfter = 0;
		let catchUps = 0;
		if (polling) yield { kind: 'connection', state: 'polling' };
		while (!signal.aborted) {
			if (polling) {
				let page: ChatEventsPage;
				try {
					page = await this.source.poll(conversationId, Math.max(after(), pollAfter), signal);
				} catch (error) {
					if (signal.aborted) return;
					if (isPermanentFailure(error)) throw error;
					failures++;
					await this.wait(retryAfterMillis(error) ?? backoffMillis(failures), signal);
					continue;
				}
				failures = 0;
				for (const event of page.events) yield { kind: 'event', event };
				pollAfter = page.nextAfter;
				if (page.hasMore) continue;
				if (page.lastSeq > page.nextAfter && catchUps < MAX_CATCH_UPS) {
					catchUps++;
					await this.wait(POLL_CATCH_UP_MS, signal);
					continue;
				}
				catchUps = 0;
				yield { kind: 'polled', activeRun: page.activeRun };
				const working =
					isWorkingRun(page.activeRun?.status) || (page.activeRun === null && queueWaits());
				await this.wait(working ? POLL_WORKING_MS : POLL_IDLE_MS, signal);
				continue;
			}

			let failed = false;
			let failure: unknown;
			let bodyArrived = false;
			try {
				for await (const item of this.source.stream(conversationId, after(), signal)) {
					if (item.kind !== 'opened' && !bodyArrived) {
						bodyArrived = true;
						failures = 0;
						yield { kind: 'connection', state: 'live' };
					}
					if (item.kind === 'retry') reconnectMillis = item.millis;
					else if (item.kind === 'event') yield { kind: 'event', event: item.event };
					else if (item.kind === 'malformed') {
						yield { kind: 'malformed', seq: item.seq, cause: item.cause };
					}
				}
			} catch (error) {
				if (signal.aborted) return;
				failed = true;
				failure = error;
			}
			if (signal.aborted) return;
			if (!failed) {
				await this.wait(reconnectMillis, signal);
				continue;
			}
			if (isPermanentFailure(failure)) throw failure;
			const retryAfter = retryAfterMillis(failure);
			if (retryAfter === null) failures++;
			const pause = retryAfter ?? backoffMillis(failures);
			if (failures >= STREAM_FAILURES_BEFORE_POLLING) {
				polling = true;
				this.pollUntil = this.now() + POLLING_KEPT_MS;
				failures = 0;
				yield { kind: 'connection', state: 'polling' };
			} else {
				yield { kind: 'connection', state: 'reconnecting' };
			}
			await this.wait(pause, signal);
		}
	}
}
