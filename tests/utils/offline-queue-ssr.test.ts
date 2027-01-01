/**
 * The offline queue and the sync loop are imported during server rendering too. There
 * they must not touch IndexedDB, the network or the page: every call is a no-op.
 */
import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';

vi.mock('$app/env', () => ({ browser: false, building: false, dev: true, version: 'test' }));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	setSyncing: vi.fn(),
	setPendingCount: vi.fn(),
	setFailedCount: vi.fn(),
	setLastSyncedAt: vi.fn(),
	addSyncError: vi.fn(),
	clearSyncErrors: vi.fn(),
	addSyncConflict: vi.fn(),
	setAuthRequired: vi.fn(),
	setServerDown: vi.fn(),
	getSyncState: () => ({ serverDown: false })
}));
vi.mock('$lib/paraglide/messages', () => ({}));
vi.mock('$lib/services/food-service.svelte', () => ({ foodService: {} }));
vi.mock('$lib/services/recipe-service.svelte', () => ({ recipeService: {} }));
vi.mock('$lib/services/goals-service.svelte', () => ({ goalsService: {} }));
vi.mock('$lib/services/preferences-service.svelte', () => ({ preferencesService: {} }));
vi.mock('$lib/services/supplement-service.svelte', () => ({ supplementService: {} }));
vi.mock('$lib/services/weight-service.svelte', () => ({ weightService: {} }));
vi.mock('$lib/services/meal-type-service.svelte', () => ({ mealTypeService: {} }));
vi.mock('$lib/services/favorites-service.svelte', () => ({ favoritesService: {} }));
vi.mock('$lib/services/reminder-service.svelte', () => ({ reminderService: {} }));
vi.mock('$lib/services/sleep-service.svelte', () => ({ sleepService: {} }));
vi.mock('$lib/services/fasting-service.svelte', () => ({ fastingService: {} }));
vi.mock('$lib/services/entry-service.svelte', () => ({ entryService: {} }));
vi.mock('$lib/services/day-properties-service.svelte', () => ({ dayPropertiesService: {} }));

const { db } = await import('$lib/db');
const queue = await import('$lib/stores/offline-queue');
const sync = await import('$lib/stores/sync');
const state = await import('$lib/stores/sync-state.svelte');

test('the queue and the sync loop do nothing during server rendering', async () => {
	await db.syncQueue.clear();
	const live = (await db.syncQueue.add({
		method: 'PATCH',
		url: '/api/foods/temp',
		body: '{}',
		createdAt: 1,
		affectedTable: 'foods',
		affectedId: 'temp'
	}))!;
	await db.syncQueue.add({
		method: 'PATCH',
		url: '/api/foods/other',
		body: '{}',
		createdAt: 2,
		nextAttemptAt: Date.now() + 60_000
	});
	await db.syncQueue.add({
		method: 'POST',
		url: '/api/entries',
		body: '{}',
		createdAt: 3,
		failedAt: 1,
		failureReason: 'HTTP 400'
	});
	const before = await db.syncQueue.toArray();
	const fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);

	const requestDrain = vi.fn();
	queue.setDrainRequester(requestDrain);
	await queue.enqueue('POST', '/api/foods', {});
	await queue.enqueue('POST', '/api/foods', {}, { nextAttemptAt: Date.now() + 2000 });
	expect(requestDrain).not.toHaveBeenCalled();
	expect(await queue.hasLiveWrites()).toBe(false);
	expect(await queue.releaseStrandedDependents()).toBe(0);
	expect(await queue.drainQueue()).toEqual([]);
	expect(await queue.pendingIdsFor('foods')).toEqual(new Set());
	expect(await queue.nextRetryAt()).toBeNull();
	expect(await queue.markFailed(live, 'HTTP 400')).toEqual([]);
	expect(await queue.listFailed()).toEqual([]);
	expect(await queue.countFailed()).toBe(0);
	await queue.scheduleRetry(live, 3, 1);
	await queue.remapQueuedIds('temp', 'server');
	await queue.retryFailed();
	await queue.discardFailed();
	await queue.removeFromQueue(live);
	await queue.clearQueue();
	expect(await sync.syncQueue()).toBe(0);
	await sync.refreshPendingCount();
	sync.startSyncListener();

	expect(await db.syncQueue.toArray()).toEqual(before);
	expect(fetchMock).not.toHaveBeenCalled();
	expect(state.setSyncing).not.toHaveBeenCalled();
	expect(state.setPendingCount).not.toHaveBeenCalled();
	vi.unstubAllGlobals();
});
