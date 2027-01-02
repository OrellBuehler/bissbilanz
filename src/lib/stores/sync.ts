import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import {
	DRAIN_BATCH_SIZE,
	drainQueue,
	removeFromQueue,
	markFailed,
	countFailed,
	scheduleRetry,
	nextRetryAt,
	remapQueuedIds,
	rewriteIds,
	backoffDelay,
	hasLiveWrites,
	isOutageStatus,
	isServerDownStatus,
	forgetRefreshOf,
	isStillQueued,
	isTransientStatus,
	retryNow,
	releaseStrandedDependents,
	setDrainRequester,
	type QueuedRequest
} from '$lib/stores/offline-queue';
import { db } from '$lib/db';
import { settleUploads, sweepWaitingPhotos, withUploads } from '$lib/photos/waiting-photos';
import { serverIsHealthy, watchRequest } from '$lib/stores/server-health';
import { extractCreatedId, remapLocalId } from '$lib/sync/temp-ids';
import {
	setSyncing,
	setPendingCount,
	setFailedCount,
	setLastSyncedAt,
	addSyncError,
	clearSyncErrors,
	addSyncConflict,
	setAuthRequired,
	setServerDown
} from '$lib/stores/sync-state.svelte';
import {
	IDEMPOTENCY_KEY_HEADER,
	CLIENT_EDITED_AT_HEADER,
	SYNC_CONFLICT_HEADER,
	SYNC_CONFLICT_SERVER_NEWER
} from '$lib/sync/contract';
import * as m from '$lib/paraglide/messages';
import {
	applyClientVersionHeaders,
	isUpdateRequired,
	reloadForUpdate
} from '$lib/utils/client-version';
import { foodService } from '$lib/services/food-service.svelte';
import { recipeService } from '$lib/services/recipe-service.svelte';
import { goalsService } from '$lib/services/goals-service.svelte';
import { preferencesService } from '$lib/services/preferences-service.svelte';
import { supplementService } from '$lib/services/supplement-service.svelte';
import { weightService } from '$lib/services/weight-service.svelte';
import { mealTypeService } from '$lib/services/meal-type-service.svelte';
import { favoritesService } from '$lib/services/favorites-service.svelte';
import { reminderService } from '$lib/services/reminder-service.svelte';
import { sleepService } from '$lib/services/sleep-service.svelte';
import { fastingService } from '$lib/services/fasting-service.svelte';
import { entryService } from '$lib/services/entry-service.svelte';
import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
import { shoppingService } from '$lib/services/shopping-service.svelte';
import { isTrainingWrite, trainingService } from '$lib/services/training-service.svelte';

let syncing = false;
let listenerStarted = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** A write was queued since the current pass read its batch. */
let drainRequested = false;
let currentPass: Promise<number> | null = null;

/** Server errors blamed on one write before it is parked, while the server itself is well. */
const MAX_RETRIES = 5;

export async function syncQueue(): Promise<number> {
	if (!browser || syncing || !navigator.onLine) return 0;
	const pass = runPass();
	currentPass = pass;
	try {
		return await pass;
	} finally {
		if (currentPass === pass) currentPass = null;
	}
}

/** Sends what is queued, a running pass included, until nothing is left or nothing moves. */
export async function drainEverything(): Promise<void> {
	while (browser && navigator.onLine && (await hasLiveWrites())) {
		if ((await (currentPass ?? syncQueue())) === 0) return;
	}
}

async function runPass(): Promise<number> {
	syncing = true;
	drainRequested = false;
	setSyncing(true);
	// Re-derived fresh each pass: a drain that gets past the item that 401'd
	// last time (e.g. after the user signs back in) clears the flag.
	setAuthRequired(false);
	let synced = 0;
	let queuedCount = 0;
	const affectedTables = new Set<string>();
	const entryDates = new Set<string>();
	const dayPropertyDates = new Set<string>();
	const trackAffected = (req: { affectedTable?: string }, day: string | undefined) => {
		if (req.affectedTable) affectedTables.add(req.affectedTable);
		if (day) (req.affectedTable === 'dayProperties' ? dayPropertyDates : entryDates).add(day);
	};
	// Ids dead-lettered by a markFailed() cascade earlier in this same pass —
	// their dependency already failed, so skip the request instead of sending
	// one that can only fail again.
	const deadLetteredThisPass = new Set<number>();

	try {
		const queued = await drainQueue();
		queuedCount = queued.length;
		// A pass with nothing due (the head still backs off) leaves earlier notices up.
		if (queued.length > 0) clearSyncErrors();
		setPendingCount(queued.length);

		for (const [index, req] of queued.entries()) {
			if (deadLetteredThisPass.has(req.id!) || !(await isStillQueued(req.id!))) {
				synced++;
				setPendingCount(queued.length - synced);
				continue;
			}
			try {
				// All queued bodies are JSON-stringified strings (FormData is excluded
				// from queuing — see apiFetch), so application/json is always correct.
				// The idempotency key + edit time make the replay safe to dedupe on the
				// server and to resolve conflicts via last-write-wins.
				const headers = applyClientVersionHeaders(
					new Headers({ 'content-type': 'application/json' })
				);
				if (req.idempotencyKey) headers.set(IDEMPOTENCY_KEY_HEADER, req.idempotencyKey);
				if (req.clientEditedAt) headers.set(CLIENT_EDITED_AT_HEADER, req.clientEditedAt);
				const day = await dayOf(req);
				const prepared = await withUploads(req.body);
				const response =
					'answer' in prepared
						? prepared.answer
						: await watchRequest((signal) =>
								fetch(req.url, {
									method: req.method,
									headers,
									body: req.method !== 'DELETE' ? prepared.body : undefined,
									signal
								})
							);
				if (!isServerDownStatus(response.status)) setServerDown(false);

				const conflict = response.headers.get(SYNC_CONFLICT_HEADER) === SYNC_CONFLICT_SERVER_NEWER;

				if (conflict) {
					// Last-write-wins: this offline edit lost to a newer change. Drop it,
					// surface the loss, and let the table refresh adopt server state.
					await removeFromQueue(req.id!);
					await forgetRefreshOf(req);
					trackAffected(req, day);
					addSyncConflict(m.sync_conflict_superseded());
					synced++;
				} else if (response.ok) {
					// Success (including idempotent replays of an already-applied write).
					if ('uploads' in prepared) {
						await settleUploads(prepared.uploads, req);
						if ([...prepared.uploads.values()].includes(null))
							addSyncError(m.offline_photo_refused());
					}
					if (req.method === 'POST' && req.affectedId && req.affectedTable) {
						await adoptServerId(req, queued.slice(index + 1), response);
					}
					await removeFromQueue(req.id!);
					trackAffected(req, day);
					synced++;
				} else if ((response.status === 404 || response.status === 410) && !isTrainingWrite(req)) {
					// The target record is gone. A delete that reaches an already-deleted
					// row has achieved its goal (idempotent success); an update means it
					// was removed on another device — surface that and move on.
					await removeFromQueue(req.id!);
					trackAffected(req, day);
					if (req.method !== 'DELETE') {
						addSyncConflict(m.sync_conflict_deleted());
					}
					synced++;
				} else if (isUpdateRequired(response)) {
					// This build is below the server's minimum version. Keep the queue
					// intact so it replays from the updated bundle.
					await reloadForUpdate();
					break;
				} else if (response.status === 401) {
					// Auth expired — stop syncing; user needs to re-authenticate.
					// Don't remove items from queue so they can be retried after re-login.
					setAuthRequired(true);
					break;
				} else if (
					response.status >= 400 &&
					response.status < 500 &&
					!isTransientStatus(response.status)
				) {
					// Client errors (400, 403, 409 duplicate/validation, 422, …) are
					// unrecoverable as-is: signing in again does not lift a 403. Park them so
					// the user can retry or discard, and go on with the rest.
					const data = await response.json().catch(() => ({}));
					const reason = (data as Record<string, string>).error ?? `HTTP ${response.status}`;
					if (response.status !== 409) {
						Sentry.captureMessage('Offline queue request rejected by the server', {
							level: 'warning',
							extra: { status: response.status, method: req.method, reason }
						});
					}
					const deadLettered = await markFailed(req.id!, reason);
					for (const id of deadLettered) deadLetteredThisPass.add(id);
					synced++;
					addSyncError(m.sync_error_item({ reason }));
					if (deadLettered.length > 1) addSyncError(m.sync_error_dependency());
					// The foods feed only lists what changed on the server, which this did not.
					if (req.affectedTable === 'foods' && req.affectedId && req.method !== 'POST') {
						void foodService.refreshById(req.affectedId);
					}
				} else {
					// An outage or a rate limit (408/425/429/502/503/504, incl. 503
					// request_in_progress for an idempotency claim still in flight) is
					// retried with backoff for as long as it takes. Another 5xx may be this
					// write's own fault: it is parked after MAX_RETRIES of them, unless the
					// server is not well either.
					const count = (req.retryCount ?? 0) + 1;
					const serverErrors = (req.serverErrors ?? 0) + (isOutageStatus(response.status) ? 0 : 1);
					if (serverErrors >= MAX_RETRIES && (await serverIsHealthy())) {
						const reason = `HTTP ${response.status}`;
						const deadLettered = await markFailed(
							req.id!,
							`${reason} after ${MAX_RETRIES} retries`
						);
						for (const id of deadLettered) deadLetteredThisPass.add(id);
						synced++;
						addSyncError(m.sync_error_gave_up({ retries: MAX_RETRIES, reason }));
						if (deadLettered.length > 1) addSyncError(m.sync_error_dependency());
					} else {
						await scheduleRetry(req.id!, count, Date.now() + backoffDelay(count), serverErrors);
						// Stop this pass; the backoff timer (or next event) re-drains.
						break;
					}
				}

				setPendingCount(queued.length - synced);
			} catch (err) {
				// The server cannot be reached. The browser may still call itself online
				// (only the server is down), so no event announces when it is back.
				if (navigator.onLine) {
					const count = (req.retryCount ?? 0) + 1;
					await scheduleRetry(req.id!, count, Date.now() + backoffDelay(count));
					if (!(err instanceof TypeError)) {
						Sentry.captureException(err, { extra: { context: 'sync.syncQueue', url: req.url } });
					}
				}
				break;
			}
		}

		// Update sync metadata for affected tables (inside try, before syncing = false)
		if (affectedTables.size > 0) {
			const now = Date.now();
			await Promise.all(
				[...affectedTables].map((tableName) => db.syncMeta.put({ tableName, lastSyncedAt: now }))
			);
		}
	} finally {
		syncing = false;
		setSyncing(false);
		if (synced > 0) {
			setLastSyncedAt(Date.now());
		}
		// Refresh from DB to account for items added during sync
		await refreshPendingCount();
		// Items parked in exponential backoff won't get an online/visibility nudge,
		// so schedule a timer to re-drain when the soonest one is due.
		await scheduleNextDrain();
	}

	if (synced > 0 && affectedTables.size > 0) {
		const refreshMap: Record<string, () => void> = {
			foods: () => foodService.refresh(),
			recipes: () => recipeService.refresh(),
			userGoals: () => goalsService.refresh(),
			userPreferences: () => preferencesService.refresh(),
			supplements: () => supplementService.refresh(),
			weightEntries: () => weightService.refresh(),
			customMealTypes: () => mealTypeService.refresh(),
			favorites: () => favoritesService.refresh(),
			reminders: () => void reminderService.refresh(),
			sleepEntries: () => void sleepService.refresh(),
			fastingSessions: () => void fastingService.refresh(),
			shoppingItems: () => void shoppingService.refresh(),
			shoppingPrefs: () => void shoppingService.refresh(),
			trainingSessions: () => void trainingService.refreshSessions(),
			trainingExercises: () => void trainingService.refreshExercises()
		};
		for (const table of affectedTables) {
			refreshMap[table]?.();
		}
		for (const date of entryDates) void entryService.refresh(date);
		for (const date of dayPropertyDates) void dayPropertiesService.refresh(date);
		// Whether a planned meal is logged follows from the diary.
		if (affectedTables.has('plannedMeals') || affectedTables.has('foodEntries')) {
			void mealPlanService.refreshLoaded();
		}
	}

	// drainQueue() returns at most DRAIN_BATCH_SIZE items. A full batch means more
	// work is very likely still queued, and an item with no backoff gate arms no
	// timer — so without this a backlog above one batch would sit untouched until
	// the next online/visibility event. Scheduled as a task (not a microtask) so
	// this pass, including the table refreshes above, fully settles first. A write
	// queued during this pass was not in its batch either.
	if (drainRequested || (queuedCount >= DRAIN_BATCH_SIZE && synced > 0)) {
		setTimeout(() => void syncQueue(), 0);
	}

	return synced;
}

/** Sends what is queued, after waiting up to ten seconds for a pass that already runs. */
export async function syncNow(): Promise<void> {
	const limit = Date.now() + 10_000;
	while (syncing && Date.now() < limit) await new Promise((resolve) => setTimeout(resolve, 50));
	await syncQueue();
}

/**
 * The diary day an entry or day-properties write belongs to, so the drain can
 * refresh that day. Read before sending: a create's row moves to its server id
 * once answered, and a delete's row is already gone (nothing to refresh).
 */
async function dayOf(req: QueuedRequest): Promise<string | undefined> {
	if (req.affectedTable === 'dayProperties') return req.affectedId;
	if (req.affectedTable !== 'foodEntries' || !req.affectedId) return undefined;
	return (await db.foodEntries.get(req.affectedId))?.date;
}

/**
 * An offline create was sent under a client-generated id. Once the server
 * answers with the real one, move the local row and repoint every queued
 * write that still names the temp id — both in Dexie and in the rest of this
 * drain batch, which was read before the remap.
 */
async function adoptServerId(
	req: { affectedTable?: string; affectedId?: string },
	rest: QueuedRequest[],
	response: Response
): Promise<void> {
	const tempId = req.affectedId!;
	const serverId = extractCreatedId(
		await response.json().catch((err) => {
			Sentry.captureException(err, { level: 'warning' });
			return null;
		})
	);
	if (!serverId || serverId === tempId) return;
	await remapLocalId(req.affectedTable!, tempId, serverId);
	await remapQueuedIds(tempId, serverId);
	for (const item of rest) rewriteIds(item, tempId, serverId);
}

/** Arm a single timer to re-drain when the next backed-off item becomes due. */
async function scheduleNextDrain(): Promise<void> {
	if (!browser) return;
	if (retryTimer) {
		clearTimeout(retryTimer);
		retryTimer = null;
	}
	const at = await nextRetryAt();
	if (at === null) return;
	const delay = Math.max(0, at - Date.now()) + 50;
	retryTimer = setTimeout(() => {
		retryTimer = null;
		void syncQueue();
	}, delay);
}

/** Update pending/failed counts from the current queue (for UI display). */
export async function refreshPendingCount(): Promise<void> {
	if (!browser) return;
	const pending = await db.syncQueue.filter((item) => !item.failedAt).count();
	setPendingCount(pending);
	setFailedCount(await countFailed());
}

export function startSyncListener(onSynced?: () => void): void {
	if (!browser || listenerStarted) return;
	listenerStarted = true;

	const drain = async () => {
		const count = await syncQueue();
		if (count > 0 && onSynced) onSynced();
	};
	const drainNow = () =>
		void retryNow()
			.catch((err: unknown) => {
				Sentry.captureException(err, { extra: { context: 'sync.retryNow' } });
			})
			.then(drain);

	// A write queued while online goes out now, or right after the running pass;
	// one behind a backoff gate gets its timer from that pass.
	setDrainRequester(() => {
		drainRequested = true;
		void drain();
	});

	// Drain anything queued in a previous session. The 'online' event does NOT
	// fire when the app loads while already connected, so without this an
	// offline-then-closed write would sit unsent until the next disconnect.
	// syncQueue() self-guards on offline/already-syncing, so this is safe.
	void releaseStrandedDependents()
		.catch((err: unknown) => {
			Sentry.captureException(err, { extra: { context: 'sync.releaseStrandedDependents' } });
		})
		.then(drainNow);
	void sweepWaitingPhotos().catch((err: unknown) => {
		Sentry.captureException(err, { extra: { context: 'sync.sweepWaitingPhotos' } });
	});

	window.addEventListener('online', drainNow);

	// Catch writes queued while the tab was hidden/backgrounded.
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') drainNow();
	});
}
