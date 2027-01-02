import { browser } from '$app/env';
import { db } from '$lib/db';

export type QueuedRequest = {
	id?: number;
	method: string;
	url: string;
	body: string;
	createdAt: number;
	affectedTable?: string;
	affectedId?: string;
	failedAt?: number;
	failureReason?: string;
	idempotencyKey?: string;
	clientEditedAt?: string;
	retryCount?: number;
	nextAttemptAt?: number;
	/** Answers that blame this request (a 500), not a server that is down. */
	serverErrors?: number;
};

type QueueMeta = {
	affectedTable?: string;
	affectedId?: string;
	idempotencyKey?: string;
	clientEditedAt?: string;
	retryCount?: number;
	nextAttemptAt?: number;
	/** When the write was started, if earlier than now: its place in the queue. */
	createdAt?: number;
};

export async function enqueue(
	method: string,
	url: string,
	body: object,
	meta?: QueueMeta
): Promise<void> {
	if (!browser) return;
	await addToQueue(method, url, body, meta);
	// Nothing else nudges the loop for a write queued while online.
	requestDrain();
}

async function addToQueue(method: string, url: string, body: object, meta?: QueueMeta) {
	await db.syncQueue.add({
		method,
		url,
		body: JSON.stringify(body),
		createdAt: meta?.createdAt ?? Date.now(),
		affectedTable: meta?.affectedTable,
		affectedId: meta?.affectedId,
		// Stable across every retry → the server replays rather than re-applies.
		idempotencyKey: meta?.idempotencyKey ?? crypto.randomUUID(),
		// The moment the user made this edit, for last-write-wins resolution.
		clientEditedAt: meta?.clientEditedAt ?? new Date().toISOString(),
		retryCount: meta?.retryCount ?? 0,
		nextAttemptAt: meta?.nextAttemptAt ?? 0
	});
}

/**
 * Queues a document that is replaced as a whole (a workout). Older queued writes of the
 * same row are dropped, parked ones included, and the new one gets a key and edit time
 * of its own: under the old key the server would replay the answer to the older copy.
 * Made for a transaction with the row itself; call `requestDrain` once that is over.
 */
export async function enqueueDocument(
	method: 'PUT' | 'DELETE',
	url: string,
	body: object,
	meta: { affectedTable: string; affectedId: string }
): Promise<void> {
	if (!browser) return;
	await db.syncQueue.filter((item) => item.url === url).delete();
	await addToQueue(method, url, body, meta);
}

/** Whether a row read for a drain is still queued, so a replaced one is not sent. */
export async function isStillQueued(id: number): Promise<boolean> {
	return (await db.syncQueue.get(id)) !== undefined;
}

let drainRequester: (() => void) | null = null;

/** Registers the sync loop, asked to drain whenever a write is queued. */
export function setDrainRequester(request: () => void): void {
	drainRequester = request;
}

/** Asks the sync loop to send what is queued. */
export function requestDrain(): void {
	drainRequester?.();
}

/** Whether a write is still waiting to go out; parked ones do not count. */
export async function hasLiveWrites(): Promise<boolean> {
	if (!browser) return false;
	return (await db.syncQueue.filter((item) => !item.failedAt).first()) !== undefined;
}

const BASE_BACKOFF_MS = 2000;
/** Only an open tab waits, so a restarted server is noticed within a minute. */
const MAX_BACKOFF_MS = 60_000;

/** Delay before the Nth retry (1-based): doubling up to a minute, plus up to a second of jitter. */
export function backoffDelay(retryCount: number): number {
	return (
		Math.min(BASE_BACKOFF_MS * 2 ** (retryCount - 1), MAX_BACKOFF_MS) +
		Math.floor(Math.random() * 1000)
	);
}

/** The server is down, restarting or busy: nothing is wrong with the request itself. */
export function isOutageStatus(status: number): boolean {
	return isServerDownStatus(status) || status === 408 || status === 425 || status === 429;
}

/** Nobody answered behind the proxy, or nothing did at all. */
export const isServerDownStatus = (status: number): boolean =>
	status === 502 || status === 503 || status === 504;

/** Server errors and 408/425/429 mean "try again later", not "this request is invalid" (matches the mobile SyncManager). */
export function isTransientStatus(status: number): boolean {
	return status >= 500 || status === 408 || status === 425 || status === 429;
}

/**
 * Max items returned by one {@link drainQueue} call. Callers must treat a full
 * batch as "more may be waiting" and schedule another pass — see syncQueue().
 */
export const DRAIN_BATCH_SIZE = 50;

export async function drainQueue(): Promise<QueuedRequest[]> {
	if (!browser) return [];
	const now = Date.now();
	const batch: QueuedRequest[] = [];
	// Strict FIFO: stop at the first live item still inside its backoff window
	// instead of skipping past it. Later items may depend on it (an edit or delete
	// of a row whose create is the one backing off), and overtaking it would send
	// the dependent first — a 404 that reads as "deleted on another device".
	// Dead-lettered items are skipped: the user has already been told about them.
	await db.syncQueue
		.orderBy('createdAt')
		.filter((item) => !item.failedAt)
		.until((item) => (item.nextAttemptAt ?? 0) > now || batch.length >= DRAIN_BATCH_SIZE)
		.each((item) => {
			batch.push(item);
		});
	return batch;
}

/**
 * Rewrite every live queued item that still references a client-generated id
 * after the server assigned the real one to the created row: the URL path
 * segment, the `affectedId`, and any id embedded in the JSON body (a food
 * entry's `foodId`, a recipe ingredient's `foodId`, …). Ids are UUIDs, so a
 * plain substring replace in the serialized body cannot hit anything else.
 */
export async function remapQueuedIds(tempId: string, serverId: string): Promise<void> {
	if (!browser || tempId === serverId) return;
	await db.syncQueue
		.filter((item) => !item.failedAt)
		.modify((item) => {
			rewriteIds(item, tempId, serverId);
		});
}

/** In-place id rewrite of one queued item (shared by the Dexie modify and the in-memory drain batch). */
export function rewriteIds(item: QueuedRequest, tempId: string, serverId: string): void {
	if (item.affectedId === tempId) item.affectedId = serverId;
	if (item.url.includes(tempId)) item.url = item.url.replaceAll(tempId, serverId);
	if (item.body.includes(tempId)) item.body = item.body.replaceAll(tempId, serverId);
}

/** Ids of rows in `affectedTable` with a live (not dead-lettered) queued write, or any. */
export async function pendingIdsFor(
	affectedTable: string,
	{ includeFailed = false } = {}
): Promise<Set<string>> {
	const ids = new Set<string>();
	if (!browser) return ids;
	await db.syncQueue
		.filter(
			(q) => q.affectedTable === affectedTable && (includeFailed || !q.failedAt) && !!q.affectedId
		)
		.each((q) => {
			ids.add(q.affectedId!);
		});
	return ids;
}

/** Persist an exponential-backoff retry: bump the count and gate re-attempts. */
export async function scheduleRetry(
	id: number,
	retryCount: number,
	nextAttemptAt: number,
	serverErrors?: number
): Promise<void> {
	if (!browser) return;
	await db.syncQueue.update(id, {
		retryCount,
		nextAttemptAt,
		...(serverErrors === undefined ? {} : { serverErrors })
	});
}

/** Lifts every backoff gate: the connection is back, or the user is looking. */
export async function retryNow(): Promise<void> {
	if (!browser) return;
	await db.syncQueue
		.where('nextAttemptAt')
		.above(0)
		.filter((item) => !item.failedAt)
		.modify({ nextAttemptAt: 0 });
}

/**
 * Soonest future backoff gate among still-pending items, or null when nothing is
 * waiting. Used to schedule a timer so backed-off items eventually retry without
 * needing an online/visibility event to nudge them.
 */
export async function nextRetryAt(): Promise<number | null> {
	if (!browser) return null;
	const now = Date.now();
	let soonest: number | null = null;
	await db.syncQueue
		.filter((item) => !item.failedAt)
		.each((item) => {
			const at = item.nextAttemptAt ?? 0;
			if (at > now && (soonest === null || at < soonest)) soonest = at;
		});
	return soonest;
}

/** Reason recorded on a queued item dead-lettered because it depends on one that failed. */
// Stryker disable next-line all: evaluated on import
export const DEPENDENCY_FAILED_REASON = 'depends on a change that failed';

const pathSegments = (url: string) => new URL(url, 'http://localhost').pathname.split('/');

/** A create: a POST for a row named by a client id that its URL does not contain. */
function isCreate(item: QueuedRequest): boolean {
	return (
		item.method === 'POST' && !!item.affectedId && !pathSegments(item.url).includes(item.affectedId)
	);
}

function containsValue(value: unknown, id: string): boolean {
	if (value === id) return true;
	return (
		!!value && typeof value === 'object' && Object.values(value).some((v) => containsValue(v, id))
	);
}

/** Whether `item` names the row `id` exactly: as its target, a URL path segment or a body value. */
function references(item: QueuedRequest, id: string): boolean {
	return (
		item.affectedId === id ||
		pathSegments(item.url).includes(id) ||
		containsValue(JSON.parse(item.body), id)
	);
}

/**
 * Marks `id` failed and returns every id dead-lettered as a result (itself
 * plus any queued item cascaded because it depended on `id`), so a caller
 * iterating the same drain batch can skip them instead of sending a request
 * that can only fail.
 */
export async function markFailed(id: number, reason: string): Promise<number[]> {
	if (!browser) return [];
	const item = await db.syncQueue.get(id);
	// Already dead-lettered by an earlier step of the same cascade (two
	// dependents sharing one affectedId each try to sweep the other in).
	if (!item || item.failedAt) return [];
	await db.syncQueue.update(id, { failedAt: Date.now(), failureReason: reason });
	const deadLettered = [id];

	// Only a failed create strands other writes: its row never gets a server id,
	// so every queued write naming its client id (an edit's URL, an entry's
	// foodId, ...) can only fail too. A rejected edit, delete or day-properties
	// write leaves the row, and everything else referring to it, valid.
	if (!isCreate(item)) return deadLettered;
	const dependents = await db.syncQueue
		.filter((q) => !q.failedAt && q.id !== id && references(q, item.affectedId!))
		.toArray();
	for (const dependent of dependents) {
		deadLettered.push(...(await markFailed(dependent.id!, DEPENDENCY_FAILED_REASON)));
	}
	return deadLettered;
}

/**
 * Earlier builds parked every queued write that mentioned a failed write's id,
 * so a rejected food edit took the entries logging that food down with it and
 * a rejected day-properties write the whole day. Returns those to the queue:
 * a dependent stays parked only while a failed create it names is parked.
 */
export async function releaseStrandedDependents(): Promise<number> {
	if (!browser) return 0;
	const failed = await db.syncQueue.where('failedAt').above(0).toArray();
	const released = new Set<number>();
	let changed = true;
	while (changed) {
		changed = false;
		const creates = failed.filter((q) => isCreate(q) && !released.has(q.id!));
		for (const item of failed) {
			if (item.failureReason !== DEPENDENCY_FAILED_REASON || released.has(item.id!)) continue;
			if (creates.some((c) => c.id !== item.id && references(item, c.affectedId!))) continue;
			released.add(item.id!);
			changed = true;
		}
	}
	if (released.size === 0) return 0;
	await db.syncQueue
		.where('id')
		.anyOf([...released])
		.modify((item) => {
			delete item.failedAt;
			delete item.failureReason;
		});
	return released.size;
}

export async function listFailed(): Promise<QueuedRequest[]> {
	if (!browser) return [];
	return db.syncQueue.where('failedAt').above(0).toArray();
}

export async function countFailed(): Promise<number> {
	if (!browser) return 0;
	return db.syncQueue.where('failedAt').above(0).count();
}

export async function retryFailed(): Promise<void> {
	if (!browser) return;
	await db.syncQueue
		.where('failedAt')
		.above(0)
		.modify((item) => {
			delete item.failedAt;
			delete item.failureReason;
			delete item.serverErrors;
		});
}

export async function discardFailed(): Promise<void> {
	if (!browser) return;
	await db.transaction('rw', db.syncQueue, db.syncMeta, async () => {
		const failed = db.syncQueue.where('failedAt').above(0);
		for (const item of await failed.toArray()) await forgetRefreshOf(item);
		await failed.delete();
	});
}

/** Marked in `syncMeta` when all workouts were read. */
export const TRAINING_HISTORY_KEY = 'trainingHistory';

/**
 * Most refreshes read the workouts of the last 90 days only. A change that was
 * given up may be to an older one, so the next refresh reads all of them again.
 */
export async function forgetRefreshOf(item: QueuedRequest): Promise<void> {
	if (item.affectedTable === 'trainingSessions') await db.syncMeta.delete(TRAINING_HISTORY_KEY);
}

export async function removeFromQueue(id: number): Promise<void> {
	if (!browser) return;
	await db.syncQueue.delete(id);
}

export async function clearQueue(): Promise<void> {
	if (!browser) return;
	await db.syncQueue.clear();
}
