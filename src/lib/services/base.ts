import type { EntityTable, Table } from 'dexie';
import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { db } from '$lib/db';
import {
	backoffDelay,
	enqueue,
	hasLiveWrites,
	isTransientStatus,
	pendingIdsFor
} from '$lib/stores/offline-queue';
import { usesWaitingPhoto } from '$lib/photos/waiting-photos';
import { addSyncConflict, addSyncError, getSyncState } from '$lib/stores/sync-state.svelte';
import { SYNC_CONFLICT_HEADER, SYNC_CONFLICT_SERVER_NEWER } from '$lib/sync/contract';
import { isQueued, sentWriteHeaders, type SentWriteHeaders } from '$lib/utils/api';
import * as m from '$lib/paraglide/messages';

type RefreshTableOpts<T extends { id: string }> = {
	table: EntityTable<T, 'id'>;
	syncTableName: string;
	fetchServer: () => Promise<T[] | null | undefined>;
	keepLocalRow?: (row: T) => boolean;
	/** Rows whose write the server refused stay as they are too, until it is retried or discarded. */
	keepParked?: boolean;
	/** Ids that must stay as they are because they were written while the server was asked. */
	writtenMeanwhile?: () => Iterable<string>;
	/** Also marked in `syncMeta`: any upload marks `syncTableName`, only a refresh marks this. */
	refreshedKey?: string;
	extraTables?: Table[];
	cascadeDelete?: (staleIds: string[]) => Promise<void>;
};

/** False when the server did not answer; the table is then unchanged. */
export async function refreshTable<T extends { id: string }>(
	opts: RefreshTableOpts<T>
): Promise<boolean> {
	try {
		const serverRows = await opts.fetchServer();
		if (!serverRows) return false;
		const serverIds = new Set(serverRows.map((r) => r.id));
		// Rows with an un-synced queued write are the local truth for now: a
		// refresh must neither delete an offline-created row (the server doesn't
		// know it yet) nor overwrite an offline edit with the stale server copy.
		const pendingIds = await pendingIdsFor(opts.syncTableName, {
			includeFailed: opts.keepParked
		});
		for (const id of opts.writtenMeanwhile?.() ?? []) pendingIds.add(id);

		const localIds = opts.keepLocalRow
			? (await opts.table.toArray()).filter(opts.keepLocalRow).map((r) => r.id)
			: ((await opts.table.toCollection().primaryKeys()) as string[]);

		const staleIds = localIds.filter((id) => !serverIds.has(id) && !pendingIds.has(id));
		const rowsToPut =
			pendingIds.size > 0 ? serverRows.filter((r) => !pendingIds.has(r.id)) : serverRows;
		const tables = [
			opts.table as Table,
			db.syncMeta as unknown as Table,
			...(opts.extraTables ?? [])
		];

		await db.transaction('rw', tables, async () => {
			if (staleIds.length > 0) {
				if (opts.cascadeDelete) await opts.cascadeDelete(staleIds);
				await opts.table.bulkDelete(staleIds as never[]);
			}
			await opts.table.bulkPut(rowsToPut);
			for (const tableName of [opts.syncTableName, opts.refreshedKey])
				if (tableName) await db.syncMeta.put({ tableName, lastSyncedAt: Date.now() });
		});
		return true;
	} catch (err) {
		// fire-and-forget — offline or network error is fine
		if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { syncTableName: opts.syncTableName } });
		}
		return false;
	}
}

type WithOfflineFallbackOpts<T> = {
	method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
	url: string;
	body: object;
	affectedTable: string;
	affectedId?: string;
	onSuccess?: (data: T) => Promise<void> | void;
	/** Puts the server's copy back after the server rejected the write. */
	revert?: () => Promise<unknown> | unknown;
	/** The caller tells the user about a rejection itself. */
	quiet?: boolean;
};

/**
 * Outcome of an offline-fallback write, for callers that need to react beyond
 * the optimistic local write — e.g. surfacing a 409 conflict in the UI
 * instead of silently swallowing it.
 */
export type OfflineFallbackResult<T> =
	| { status: 'applied'; data?: T; response: Response }
	| { status: 'queued' }
	| { status: 'error'; response: Response; error?: unknown };

/**
 * Answers after which the same request can still go through: later, or once the
 * user signs in again. A 403 is not one of them: signing in again does not lift it.
 */
export const isRetryableStatus = (status: number) => isTransientStatus(status) || status === 401;

/**
 * Queue metadata for a write whose online attempt failed: that attempt counts as
 * the first try, and the write keeps its place from when it was started, ahead of
 * anything queued while its request was still open.
 */
export const retryMeta = (sent: SentWriteHeaders, startedAt: number) => ({
	...sent,
	createdAt: startedAt,
	retryCount: 1,
	nextAttemptAt: Date.now() + backoffDelay(1)
});

/**
 * Whether a write must join the queue instead of going out now: offline, without a
 * server, or while an earlier write still waits there. Sent online it would overtake that one, as a
 * delete reaching the server before the create it undoes does. Parked writes do
 * not hold anything back.
 */
export async function mustQueue(): Promise<boolean> {
	return (
		browser && (navigator.onLine === false || getSyncState().serverDown || (await hasLiveWrites()))
	);
}

export async function withOfflineFallback<T>(
	apiCall: () => Promise<{ data?: T; error?: unknown; response: Response }>,
	opts: WithOfflineFallbackOpts<T>
): Promise<OfflineFallbackResult<T>> {
	const startedAt = Date.now();
	// Enqueue directly instead of letting the api client do it: the client only
	// knows the URL, so it cannot attach `affectedId`, and without that a queued
	// create can't be remapped to its server id later. A photo that waits on the device
	// is uploaded by the queue, right before the write that names it.
	if (usesWaitingPhoto(opts.body) || (await mustQueue())) {
		await enqueue(opts.method, opts.url, opts.body, {
			affectedTable: opts.affectedTable,
			affectedId: opts.affectedId
		});
		return { status: 'queued' };
	}
	let result: { data?: T; error?: unknown; response: Response };
	try {
		result = await apiCall();
	} catch (err) {
		// Only a failed fetch carries the key the request was sent with. Any other
		// error (e.g. an unreadable response body) means the server may already
		// have accepted the write, so replaying it under a fresh key would
		// duplicate it.
		const sent = sentWriteHeaders(err);
		if (!sent.idempotencyKey) {
			Sentry.captureException(err, { extra: { url: opts.url } });
			return { status: 'error', response: new Response(null, { status: 500 }) };
		}
		await queueRetry(opts, sent, startedAt);
		return { status: 'queued' };
	}
	const { data, error, response } = result;
	if (isQueued(response)) return { status: 'queued' };
	// response.ok (not `data`) is the success signal — some endpoints (e.g. a
	// 204 DELETE) succeed with no body, so onSuccess must still run for those.
	if (response.ok) {
		if (opts.onSuccess) {
			try {
				await opts.onSuccess(data as T);
			} catch (err) {
				Sentry.captureException(err, { extra: { url: opts.url } });
			}
		}
		return { status: 'applied', data, response };
	}
	if (isRetryableStatus(response.status)) {
		// Same key and edit time as the attempt that just failed: if it did reach
		// the database, the server replays its answer instead of applying it twice.
		await queueRetry(opts, sentWriteHeaders(response), startedAt);
		return { status: 'queued' };
	}
	// The row is gone already, which is what a delete wanted.
	if (opts.method === 'DELETE' && (response.status === 404 || response.status === 410)) {
		return { status: 'applied', response };
	}
	await rejected(opts, response, error);
	return { status: 'error', response, error };
}

async function queueRetry<T>(
	opts: WithOfflineFallbackOpts<T>,
	sent: SentWriteHeaders,
	startedAt: number
) {
	await enqueue(opts.method, opts.url, opts.body, {
		affectedTable: opts.affectedTable,
		affectedId: opts.affectedId,
		...retryMeta(sent, startedAt)
	});
}

/**
 * The server refused the write as it is (validation, duplicate, last-write-wins
 * conflict, row deleted elsewhere). Retrying cannot help, so put the server's
 * copy back over the optimistic one and tell the user, as the queued path does.
 */
async function rejected<T>(opts: WithOfflineFallbackOpts<T>, response: Response, error: unknown) {
	if (opts.revert) {
		try {
			await opts.revert();
		} catch (err) {
			Sentry.captureException(err, { extra: { url: opts.url } });
		}
	}
	if (!opts.quiet) reportRejection(opts.method, response, error);
}

/** The notice the sync queue shows for the same answer. */
export function reportRejection(method: string, response: Response, error: unknown): void {
	if (response.headers.get(SYNC_CONFLICT_HEADER) === SYNC_CONFLICT_SERVER_NEWER) {
		addSyncConflict(m.sync_conflict_superseded());
	} else if (response.status === 404 || response.status === 410) {
		addSyncConflict(m.sync_conflict_deleted());
	} else {
		const message = (error as { error?: unknown } | undefined)?.error;
		const reason = typeof message === 'string' ? message : `HTTP ${response.status}`;
		if (response.status !== 409) {
			Sentry.captureMessage('Online write rejected by the server', {
				level: 'warning',
				extra: { status: response.status, method, reason }
			});
		}
		addSyncError(m.sync_error_item({ reason }));
	}
}
