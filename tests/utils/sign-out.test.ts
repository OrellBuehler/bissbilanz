import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
	syncNow: vi.fn(),
	clearAllData: vi.fn(),
	clearCacheStorage: vi.fn(),
	pending: 0
}));

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock('$lib/i18n', () => ({ localizedPath: (path: string) => path }));
vi.mock('$lib/db', () => ({
	clearAllData: h.clearAllData,
	clearCacheStorage: h.clearCacheStorage
}));
vi.mock('$lib/stores/sync', () => ({
	syncNow: h.syncNow,
	refreshPendingCount: vi.fn(),
	drainEverything: async () => {}
}));
vi.mock('$lib/outbox/store', async () => ({
	dexieOutboxStore: (await import('../helpers/outbox')).memoryOutboxStore().store
}));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	getSyncState: () => ({ pendingCount: h.pending }),
	setAuthRequired: vi.fn(),
	setServerDown: vi.fn()
}));

import { outbox } from '$lib/outbox/outbox.svelte';
import { logout, unsentCount } from '$lib/stores/auth.svelte';

const location = { href: '' };
let send: () => Promise<void>;
const write = () => outbox.submit({ id: 'm1', kind: 'chat', lane: 'chat:1', payload: {} });
const requests = () => vi.mocked(fetch).mock.calls.map(([url]) => url);

beforeEach(async () => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	h.pending = 0;
	h.clearAllData.mockResolvedValue(undefined);
	h.clearCacheStorage.mockResolvedValue(undefined);
	location.href = '';
	vi.stubGlobal('window', { location });
	vi.stubGlobal('navigator', { onLine: false });
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}'))
	);
	send = async () => undefined;
	outbox.handle('chat', { holdsLane: true, refusalOf: () => null, send: () => send() });
	outbox.reset();
	await write();
});

afterEach(() => {
	outbox.reset();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('logout', () => {
	test('sends what waits for the assistant first', async () => {
		h.pending = 2;
		expect(unsentCount()).toBe(3);
		h.syncNow.mockImplementation(async () => (h.pending = 0));
		vi.stubGlobal('navigator', { onLine: true });
		const confirm = vi.fn();
		await logout(confirm);
		expect(confirm).not.toHaveBeenCalled();
		expect(requests()).toEqual(['/api/auth/logout']);
		expect(h.clearAllData).toHaveBeenCalled();
		expect(location.href).toBe('/login');
	});

	test('asks before messages are lost, and stays when the user does not want that', async () => {
		await logout(async () => false);
		expect(requests()).toEqual([]);
		expect(h.clearAllData).not.toHaveBeenCalled();
		expect(outbox.items).toHaveLength(1);

		await logout(async () => true);
		expect(outbox.items).toEqual([]);
		expect(location.href).toBe('/login');
	});

	test('does not wait for a server that does not answer', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		h.syncNow.mockResolvedValue(undefined);
		send = () => new Promise(() => undefined);
		const confirm = vi.fn(async () => false);
		const done = logout(confirm);
		await vi.advanceTimersByTimeAsync(10_000);
		await done;
		expect(confirm).toHaveBeenCalledOnce();
	});
});
