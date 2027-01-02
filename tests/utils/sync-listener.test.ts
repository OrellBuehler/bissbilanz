/**
 * startSyncListener() wires the drain to page load, the browser coming back online and
 * the tab becoming visible again. Each test loads a fresh sync module (the listener
 * starts once per page) against stub window/document event targets.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@sentry/sveltekit', () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));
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
vi.mock('$lib/paraglide/messages', () => ({
	sync_conflict_superseded: () => 'superseded',
	sync_conflict_deleted: () => 'deleted',
	sync_error_item: () => 'error item',
	sync_error_gave_up: () => 'gave up',
	sync_error_dependency: () => 'dependency'
}));
vi.mock('$lib/services/food-service.svelte', () => ({ foodService: { refresh: vi.fn() } }));
vi.mock('$lib/services/recipe-service.svelte', () => ({ recipeService: { refresh: vi.fn() } }));
vi.mock('$lib/services/goals-service.svelte', () => ({ goalsService: { refresh: vi.fn() } }));
vi.mock('$lib/services/preferences-service.svelte', () => ({
	preferencesService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/supplement-service.svelte', () => ({
	supplementService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/weight-service.svelte', () => ({ weightService: { refresh: vi.fn() } }));
vi.mock('$lib/services/meal-type-service.svelte', () => ({
	mealTypeService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/favorites-service.svelte', () => ({
	favoritesService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/reminder-service.svelte', () => ({
	reminderService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/sleep-service.svelte', () => ({ sleepService: { refresh: vi.fn() } }));
vi.mock('$lib/services/fasting-service.svelte', () => ({
	fastingService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/entry-service.svelte', () => ({ entryService: { refresh: vi.fn() } }));
vi.mock('$lib/services/day-properties-service.svelte', () => ({
	dayPropertiesService: { refresh: vi.fn() }
}));

const { db } = await import('$lib/db');
const { enqueue } = await import('$lib/stores/offline-queue');

let sent: string[];
let win: EventTarget;
let doc: EventTarget & { visibilityState: DocumentVisibilityState };
let registered: string[];

async function freshListener() {
	vi.resetModules();
	return (await import('$lib/stores/sync')).startSyncListener;
}

async function settle() {
	for (let i = 0; i < 300; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

function recording<T extends EventTarget>(target: T): T {
	const add = target.addEventListener.bind(target);
	target.addEventListener = (...args: Parameters<EventTarget['addEventListener']>) => {
		registered.push(args[0]);
		add(...args);
	};
	return target;
}

beforeEach(async () => {
	sent = [];
	registered = [];
	win = recording(new EventTarget());
	doc = recording(Object.assign(new EventTarget(), { visibilityState: 'visible' as const }));
	vi.stubGlobal('window', win);
	vi.stubGlobal('document', doc);
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			sent.push(url);
			return new Response('{}', { status: 200 });
		})
	);
	await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('startSyncListener', () => {
	test('sends what an earlier visit queued as soon as it starts', async () => {
		await enqueue('PATCH', '/api/foods/f1', { name: 'Skyr' });
		const startSyncListener = await freshListener();

		startSyncListener();
		await settle();

		expect(sent).toEqual(['/api/foods/f1']);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('drains again when the browser comes back online', async () => {
		const startSyncListener = await freshListener();
		startSyncListener();
		await settle();
		await enqueue('PATCH', '/api/foods/f1', {});

		win.dispatchEvent(new Event('online'));
		await settle();

		expect(sent).toEqual(['/api/foods/f1']);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('does not wait out a backoff once the connection is back or the tab is opened', async () => {
		const startSyncListener = await freshListener();
		startSyncListener();
		await settle();
		const gated = { retryCount: 6, nextAttemptAt: Date.now() + 60_000 };

		await enqueue('PATCH', '/api/foods/f1', {}, gated);
		await settle();
		expect(sent).toEqual([]);
		win.dispatchEvent(new Event('online'));
		await settle();
		expect(sent).toEqual(['/api/foods/f1']);

		await enqueue('PATCH', '/api/foods/f2', {}, gated);
		doc.dispatchEvent(new Event('visibilitychange'));
		await settle();
		expect(sent).toEqual(['/api/foods/f1', '/api/foods/f2']);
	});

	test('drains when the tab becomes visible, not when it is hidden', async () => {
		const startSyncListener = await freshListener();
		startSyncListener();
		await settle();
		await enqueue('PATCH', '/api/foods/f1', {});

		doc.visibilityState = 'hidden';
		doc.dispatchEvent(new Event('visibilitychange'));
		await settle();
		expect(sent).toEqual([]);

		doc.visibilityState = 'visible';
		doc.dispatchEvent(new Event('visibilitychange'));
		await settle();
		expect(sent).toEqual(['/api/foods/f1']);
	});

	test('reports a pass that synced something, not one that found nothing', async () => {
		const onSynced = vi.fn();
		const startSyncListener = await freshListener();
		startSyncListener(onSynced);
		await settle();
		expect(onSynced).not.toHaveBeenCalled();

		await enqueue('PATCH', '/api/foods/f1', {});
		win.dispatchEvent(new Event('online'));
		await settle();

		expect(onSynced).toHaveBeenCalledTimes(1);
	});

	test('first returns writes the old cascade parked to the queue, then sends them', async () => {
		await db.syncQueue.bulkAdd([
			{
				method: 'PATCH',
				url: '/api/foods/f1',
				body: '{"barcode":"1"}',
				createdAt: 1,
				affectedTable: 'foods',
				affectedId: 'f1',
				failedAt: 1,
				failureReason: 'duplicate barcode'
			},
			{
				method: 'POST',
				url: '/api/entries',
				body: '{"foodId":"f1"}',
				createdAt: 2,
				affectedTable: 'foodEntries',
				affectedId: 'e1',
				failedAt: 1,
				failureReason: 'depends on a change that failed'
			}
		]);
		const startSyncListener = await freshListener();

		startSyncListener();
		await settle();

		expect(sent).toEqual(['/api/entries']);
		expect((await db.syncQueue.toArray()).map((q) => q.url)).toEqual(['/api/foods/f1']);
	});

	test('still drains, and reports why, when the parked writes cannot be read', async () => {
		await db.syncQueue.bulkAdd([
			{
				method: 'POST',
				url: '/api/foods',
				body: 'not json',
				createdAt: 1,
				affectedTable: 'foods',
				affectedId: 'f1',
				failedAt: 1,
				failureReason: 'HTTP 400'
			},
			{
				method: 'POST',
				url: '/api/entries',
				body: 'not json',
				createdAt: 2,
				failedAt: 1,
				failureReason: 'depends on a change that failed'
			},
			{ method: 'PATCH', url: '/api/foods/f2', body: '{}', createdAt: 3 }
		]);
		const startSyncListener = await freshListener();
		const Sentry = await import('@sentry/sveltekit');

		startSyncListener();
		await settle();

		expect(sent).toEqual(['/api/foods/f2']);
		expect(vi.mocked(Sentry.captureException).mock.calls).toEqual([
			[expect.any(SyntaxError), { extra: { context: 'sync.releaseStrandedDependents' } }]
		]);
	});

	test('sends a write queued behind a backoff gate once the gate has passed', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		const startSyncListener = await freshListener();
		const queue = await import('$lib/stores/offline-queue');
		startSyncListener();
		await settle();

		await queue.enqueue(
			'PATCH',
			'/api/foods/f1',
			{},
			{ retryCount: 1, nextAttemptAt: Date.now() + 2000 }
		);
		await settle();
		vi.advanceTimersByTime(2049);
		await settle();
		expect(sent).toEqual([]);

		vi.advanceTimersByTime(1);
		await settle();
		expect(sent).toEqual(['/api/foods/f1']);
		vi.useRealTimers();
	});

	test('sends a write queued while online at once', async () => {
		const startSyncListener = await freshListener();
		const queue = await import('$lib/stores/offline-queue');
		startSyncListener();
		await settle();

		await queue.enqueue('PATCH', '/api/foods/f1', {});
		await settle();

		expect(sent).toEqual(['/api/foods/f1']);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('sends a write queued during a pass right after that pass', async () => {
		const startSyncListener = await freshListener();
		const queue = await import('$lib/stores/offline-queue');
		startSyncListener();
		await settle();
		let answerFirst!: () => void;
		vi.mocked(fetch).mockImplementationOnce(async (url) => {
			sent.push(url as string);
			await new Promise<void>((resolve) => (answerFirst = resolve));
			return new Response('{}', { status: 200 });
		});

		await queue.enqueue('PATCH', '/api/foods/f1', {});
		await settle();
		await queue.enqueue('PATCH', '/api/foods/f2', {});
		await settle();
		expect(sent).toEqual(['/api/foods/f1']);

		answerFirst();
		await vi.waitFor(() => expect(sent).toEqual(['/api/foods/f1', '/api/foods/f2']));
		await settle();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('starting it again adds no second set of listeners', async () => {
		const onSynced = vi.fn();
		const startSyncListener = await freshListener();

		startSyncListener();
		startSyncListener(onSynced);
		await settle();

		expect(registered).toEqual(['online', 'visibilitychange']);
		await enqueue('PATCH', '/api/foods/f1', {});
		win.dispatchEvent(new Event('online'));
		await settle();
		expect(onSynced).not.toHaveBeenCalled();
	});
});
