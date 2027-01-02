import * as Sentry from '@sentry/sveltekit';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { browser } from '$app/env';
import { backoffDelay, isOutageStatus, isServerDownStatus } from '$lib/stores/offline-queue';
import { serverIsHealthy } from '$lib/stores/server-health';
import { drainEverything } from '$lib/stores/sync';
import { setAuthRequired, setServerDown } from '$lib/stores/sync-state.svelte';
import { dexieOutboxStore } from './store';
import type {
	OutboxItem,
	OutboxKind,
	OutboxState,
	OutboxStore,
	Sender,
	SubmitResult
} from './types';

/** How long diary changes may take before something new is sent ahead of them. */
const SYNC_FIRST_MS = 5_000;
/** The same for something that waited, which usually has a whole offline day before it. */
const SYNC_FIRST_LATE_MS = 60_000;
const LATE_AFTER_MS = 60_000;
/** Failures that blame one item, while the server is well, before the user has to decide. */
const MAX_SERVER_ERRORS = 5;
const CHANNEL = 'bissbilanz-outbox';

const numberField = (error: unknown, field: 'status' | 'retryAfter'): number | null => {
	const value = (error as Record<string, unknown> | null)?.[field];
	return typeof value === 'number' ? value : null;
};

/** No answer, or one that says the server is down, busy or wants the user to sign in again. */
export function isOutage(error: unknown): boolean {
	const status = numberField(error, 'status');
	if (status !== null) return isOutageStatus(status) || status === 401;
	return error instanceof TypeError;
}

const isOnline = () => browser && navigator.onLine !== false;

/**
 * What the user sends to the assistant (chat messages, AI tasks, replies) until the server
 * has it. The sync queue replays edits of the diary; an item here is shown while it waits,
 * carries photos and has an answer somebody is waiting for. Both wait out an outage for as
 * long as it takes, and diary changes go first, so that the assistant sees them.
 */
export function createOutbox(store: OutboxStore = dexieOutboxStore) {
	let items = $state.raw<OutboxItem[]>([]);
	const sending = new SvelteSet<string>();
	const senders = new SvelteMap<OutboxKind, Sender>();
	const loaders = new SvelteMap<OutboxKind, () => Promise<unknown>>();
	const running = new SvelteMap<string, Promise<void>>();
	/** Kept in memory only, because the device has no room for it. */
	const unsaved = new SvelteSet<string>();
	/** Somebody waits for how the current attempt ends. */
	const awaited = new SvelteSet<string>();
	let timer: ReturnType<typeof setTimeout> | null = null;
	let writes: Promise<unknown> = Promise.resolve();
	let changes = 0;
	let channel: BroadcastChannel | null = null;
	let stop: (() => void) | null = null;
	let onRefusedLate: ((item: OutboxItem) => void) | null = null;

	const find = (id: string) => items.find((item) => item.id === id);

	const dueAt = (item: OutboxItem) => Math.max(item.nextAttemptAt, item.heldUntil);

	/** One database step after the other, so that a reload never reads half a change. */
	function inTurn<T>(step: () => Promise<T>): Promise<T> {
		const next = writes.then(step);
		writes = next.then(
			() => undefined,
			() => undefined
		);
		return next;
	}

	/** False, and reported, when the database refused (usually a full disk). */
	async function persist(step: () => Promise<void>): Promise<boolean> {
		try {
			await inTurn(step);
			channel?.postMessage('changed');
			return true;
		} catch (error) {
			Sentry.captureException(error, { level: 'warning', extra: { context: 'outbox.persist' } });
			return false;
		}
	}

	/** An item the device has no room for still goes out now, and is lost when the app closes. */
	async function save(item: OutboxItem): Promise<void> {
		unsaved.add(item.id);
		if (await persist(() => store.put(item))) unsaved.delete(item.id);
	}

	async function readAll(): Promise<OutboxItem[] | null> {
		try {
			return await inTurn(() => store.all());
		} catch (error) {
			Sentry.captureException(error, { extra: { context: 'outbox.read' } });
			return null;
		}
	}

	async function reload(): Promise<void> {
		let before: number;
		let stored: OutboxItem[] | null;
		do {
			before = changes;
			stored = await readAll();
		} while (before !== changes);
		if (stored === null) return;
		const previous = items;
		items = [...stored, ...previous.filter((item) => unsaved.has(item.id))].toSorted(
			(a, b) => a.createdAt - b.createdAt
		);
		for (const item of previous) {
			if (!find(item.id) && !sending.has(item.id)) senders.get(item.kind)?.goneElsewhere?.(item);
		}
		schedule();
	}

	async function change(id: string, patch: Partial<OutboxItem>): Promise<void> {
		const current = find(id);
		if (!current) return;
		const next = { ...current, ...patch };
		changes++;
		items = items.map((item) => (item.id === id ? next : item));
		await save(next);
	}

	async function drop(ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		changes++;
		items = items.filter((item) => !ids.includes(item.id));
		for (const id of ids) unsaved.delete(id);
		// One that stays behind goes out again, and the server recognises it.
		await persist(() => store.remove(ids));
	}

	async function senderOf(kind: OutboxKind): Promise<Sender> {
		const load = loaders.get(kind);
		if (!senders.has(kind) && load) await load();
		const sender = senders.get(kind);
		if (!sender) throw new Error(`No sender for ${kind}`);
		return sender;
	}

	async function syncFirst(item: OutboxItem): Promise<void> {
		const late = Date.now() - item.createdAt > LATE_AFTER_MS;
		let limit: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<'timeout'>((resolve) => {
			limit = setTimeout(() => resolve('timeout'), late ? SYNC_FIRST_LATE_MS : SYNC_FIRST_MS);
		});
		try {
			if ((await Promise.race([drainEverything(), timeout])) === 'timeout') {
				Sentry.addBreadcrumb({
					category: 'outbox',
					level: 'info',
					message: 'Sent before the sync queue drained'
				});
			}
		} finally {
			clearTimeout(limit);
		}
	}

	async function attempt(item: OutboxItem, sender: Sender): Promise<void> {
		try {
			await sender.send(item);
			setServerDown(false);
			await drop([item.id]);
		} catch (error) {
			const current = find(item.id);
			if (!current) return;
			const status = numberField(error, 'status');
			if (status === 401) setAuthRequired(true);
			setServerDown(
				isOnline() && (status === null ? error instanceof TypeError : isServerDownStatus(status))
			);
			const serverErrors = current.serverErrors + (isOutage(error) ? 0 : 1);
			const refusal =
				sender.refusalOf(error, false) ??
				(serverErrors >= MAX_SERVER_ERRORS && (await serverIsHealthy())
					? sender.refusalOf(error, true)
					: null);
			Sentry.addBreadcrumb({
				category: 'outbox',
				level: 'info',
				message: `${item.kind} ${refusal === null ? 'waits' : 'was refused'}`,
				data: { reason: error instanceof Error ? error.message : String(error), status }
			});
			if (refusal !== null) {
				await change(item.id, { refusal });
				if (!awaited.has(item.id)) {
					const refused = find(item.id) ?? item;
					if (sender.refusedLate) sender.refusedLate(refused);
					else onRefusedLate?.(refused);
				}
				return;
			}
			if (current.attempts === 0 && !isOutage(error) && (status === null || status >= 500)) {
				Sentry.captureException(error, { extra: { context: 'outbox.send', kind: item.kind } });
			}
			const attempts = current.attempts + 1;
			const wait = (numberField(error, 'retryAfter') ?? 0) * 1000 || backoffDelay(attempts);
			await change(item.id, { attempts, serverErrors, nextAttemptAt: Date.now() + wait });
		}
	}

	/** The item of a lane that goes next, or null while the lane waits. */
	function nextOf(lane: string): OutboxItem | null {
		const now = Date.now();
		for (const item of items) {
			if (item.lane !== lane) continue;
			if (item.refusal === null && item.heldUntil <= now) {
				return item.nextAttemptAt <= now ? item : null;
			}
			if (senders.get(item.kind)?.holdsLane !== false) return null;
		}
		return null;
	}

	async function runLane(lane: string): Promise<void> {
		for (const item of items) if (item.lane === lane) await senderOf(item.kind);
		for (;;) {
			const next = isOnline() ? nextOf(lane) : null;
			if (!next) return;
			sending.add(next.id);
			try {
				// Another tab may have sent it while this one waited for the lane.
				if (!unsaved.has(next.id) && !(await inTurn(() => store.get(next.id)))) {
					sending.delete(next.id);
					await reload();
					continue;
				}
				await syncFirst(next);
				const item = find(next.id);
				if (item) await attempt(item, await senderOf(item.kind));
			} finally {
				sending.delete(next.id);
			}
		}
	}

	/** One lane at a time across all tabs, where the browser can tell. */
	function withLane(lane: string, run: () => Promise<void>): Promise<void> {
		const locks = (navigator as { locks?: LockManager }).locks;
		return locks ? locks.request(`${CHANNEL}:${lane}`, run) : run();
	}

	function drainLane(lane: string): Promise<void> {
		const active = running.get(lane);
		if (active) return active;
		const run = withLane(lane, () => runLane(lane))
			.catch((error: unknown) => {
				Sentry.captureException(error, { extra: { context: 'outbox.lane' } });
			})
			.finally(() => {
				running.delete(lane);
				schedule();
			});
		running.set(lane, run);
		return run;
	}

	async function drain(): Promise<void> {
		if (!isOnline()) return;
		const lanes = items.map((item) => item.lane);
		await Promise.all(lanes.filter((lane, index) => lanes.indexOf(lane) === index).map(drainLane));
	}

	function schedule(): void {
		if (timer) clearTimeout(timer);
		timer = null;
		const now = Date.now();
		const due = items.filter((item) => item.refusal === null && dueAt(item) > now).map(dueAt);
		if (due.length === 0 || !isOnline()) return;
		timer = setTimeout(
			() => {
				timer = null;
				void drain();
			},
			Math.min(...due) - now + 50
		);
	}

	function liftWaits(lane?: string): void {
		changes++;
		items = items.map((item) =>
			item.nextAttemptAt > 0 && (lane === undefined || item.lane === lane)
				? { ...item, nextAttemptAt: 0 }
				: item
		);
	}

	/** Tries everything that waits now: the connection is back, or the user is looking. */
	async function retryNow(): Promise<void> {
		liftWaits();
		await drain();
	}

	function stateOf(id: string): OutboxState | null {
		const item = find(id);
		if (!item) return null;
		if (sending.has(id)) return 'sending';
		if (item.refusal !== null) return 'refused';
		// Right behind the one that is on its way, so about to follow it.
		const first = items.find((other) => other.lane === item.lane);
		return item.attempts === 0 && first && sending.has(first.id) ? 'sending' : 'waiting';
	}

	const untried = (id: string) => {
		const item = find(id);
		return item !== undefined && item.attempts === 0 && item.refusal === null;
	};

	async function firstAttempt(id: string, lane: string, waitMs?: number): Promise<SubmitResult> {
		if (!isOnline()) return 'waiting';
		const attempted = async () => {
			liftWaits(lane);
			await drainLane(lane);
			// The lane may have been past this item already when it joined.
			if (untried(id)) await drainLane(lane);
		};
		let limit: ReturnType<typeof setTimeout> | undefined;
		awaited.add(id);
		try {
			await (waitMs === undefined
				? attempted()
				: Promise.race([
						attempted(),
						new Promise<void>((resolve) => {
							limit = setTimeout(resolve, waitMs);
						})
					]));
		} finally {
			clearTimeout(limit);
			awaited.delete(id);
		}
		const item = find(id);
		if (!item) return 'sent';
		return item.refusal === null ? 'waiting' : 'refused';
	}

	/**
	 * Takes something over and tries to send it right away. Resolves once the first attempt
	 * is over, after `waitMs` at the latest, or at once without a connection.
	 */
	async function submit<Payload>(
		item: Pick<OutboxItem<Payload>, 'id' | 'kind' | 'lane' | 'payload'>,
		waitMs?: number
	): Promise<SubmitResult> {
		const entry: OutboxItem = {
			...item,
			// Never before an earlier one, also within a millisecond or after the clock was set back.
			createdAt: Math.max(Date.now(), (items.at(-1)?.createdAt ?? 0) + 1),
			attempts: 0,
			nextAttemptAt: 0,
			heldUntil: 0,
			serverErrors: 0,
			refusal: null
		};
		changes++;
		items = [...items, entry];
		await save(entry);
		return firstAttempt(entry.id, entry.lane, waitMs);
	}

	/** Sends a refused item again, in its old place, changed or not. */
	async function retry(id: string, payload?: unknown, waitMs?: number): Promise<SubmitResult> {
		const item = find(id);
		if (!item) return 'sent';
		await change(id, {
			refusal: null,
			attempts: 0,
			nextAttemptAt: 0,
			heldUntil: 0,
			serverErrors: 0,
			...(payload === undefined ? {} : { payload })
		});
		return firstAttempt(id, item.lane, waitMs);
	}

	/** Forgets everything in memory, after the database was cleared. */
	function reset(): void {
		changes++;
		items = [];
		unsaved.clear();
		schedule();
	}

	/** Loads what earlier sessions left, sends it, and keeps trying from then on. */
	async function start(): Promise<void> {
		if (!browser) return;
		if (!stop) {
			const now = () => void retryNow();
			const seen = () => {
				if (document.visibilityState === 'visible') now();
			};
			if (typeof BroadcastChannel !== 'undefined') {
				channel = new BroadcastChannel(CHANNEL);
				channel.onmessage = () => void reload();
			}
			window.addEventListener('online', now);
			document.addEventListener('visibilitychange', seen);
			stop = () => {
				window.removeEventListener('online', now);
				document.removeEventListener('visibilitychange', seen);
				channel?.close();
				channel = null;
				if (timer) clearTimeout(timer);
				timer = null;
			};
		}
		await reload();
		await retryNow();
	}

	return {
		get items() {
			return items;
		},
		/** Registers how one kind is sent. */
		handle<Payload, Refusal>(kind: OutboxKind, sender: Sender<Payload, Refusal>) {
			senders.set(kind, sender as unknown as Sender);
		},
		/** Registers the module that handles a kind, loaded once something of it waits. */
		loadWith(kind: OutboxKind, load: () => Promise<unknown>) {
			loaders.set(kind, load);
		},
		/** Told about a refusal nobody waited for, where the kind has no answer of its own. */
		set onRefusedLate(listener: (item: OutboxItem) => void) {
			onRefusedLate = listener;
		},
		find,
		stateOf,
		/** Whether it would still be there after the app was closed. */
		isSaved: (id: string) => find(id) !== undefined && !unsaved.has(id),
		submit,
		retry,
		change,
		/** Keeps an item back while the user changes it; `release` lets it go again. */
		hold: (id: string, ms: number) => change(id, { heldUntil: Date.now() + ms }),
		release: async (id: string) => {
			await change(id, { heldUntil: 0 });
			await drain();
		},
		/** Takes items back. What waited behind a refused one goes out. */
		remove: async (...ids: string[]) => {
			await drop(ids);
			void drain();
		},
		reload,
		retryNow,
		reset,
		start,
		stop: () => {
			stop?.();
			stop = null;
		}
	};
}

export type Outbox = ReturnType<typeof createOutbox>;

export const outbox = createOutbox();
