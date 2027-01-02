import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutboxItem, Sender } from '$lib/outbox/types';
import { memoryOutboxStore } from '../helpers/outbox';

const mocks = vi.hoisted(() => ({
	drainEverything: vi.fn(),
	serverIsHealthy: vi.fn(),
	captureException: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: mocks.captureException,
	addBreadcrumb: mocks.addBreadcrumb
}));
vi.mock('$lib/stores/sync', () => ({ drainEverything: mocks.drainEverything }));
vi.mock('$lib/stores/server-health', () => ({ serverIsHealthy: mocks.serverIsHealthy }));

import { createOutbox, type Outbox } from '$lib/outbox/outbox.svelte';
import { getSyncState, setAuthRequired, setServerDown } from '$lib/stores/sync-state.svelte';

const failure = (status: number, retryAfter: number | null = null) =>
	Object.assign(new Error(`HTTP ${status}`), { status, retryAfter });
const unreachable = () => new TypeError('Failed to fetch');

let send: ReturnType<typeof vi.fn<(item: OutboxItem) => Promise<void>>>;
let memory: ReturnType<typeof memoryOutboxStore>;
let outbox: Outbox;

const sender = (overrides: Partial<Sender> = {}): Sender => ({
	send,
	holdsLane: true,
	refusalOf: (error, final) => {
		const status = (error as { status?: number }).status;
		return status === 400 || (final && status === 500) ? { code: `E${status}` } : null;
	},
	...overrides
});

const open = (overrides: Partial<Sender> = {}) => {
	const next = createOutbox(memory.store);
	next.handle('chat', sender(overrides));
	return next;
};

const put = (id: string, lane = 'a', waitMs?: number) =>
	outbox.submit({ id, kind: 'chat', lane, payload: { text: id } }, waitMs);
const sentIds = () => send.mock.calls.map(([item]) => item.id);
const go = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });
const listeners = new Map<string, () => void>();

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(Math, 'random').mockReturnValue(0);
	for (const mock of Object.values(mocks)) mock.mockReset();
	mocks.drainEverything.mockResolvedValue(undefined);
	mocks.serverIsHealthy.mockResolvedValue(true);
	setAuthRequired(false);
	setServerDown(false);
	listeners.clear();
	vi.stubGlobal('window', {
		addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
		removeEventListener: () => undefined
	});
	vi.stubGlobal('document', {
		visibilityState: 'visible',
		addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
		removeEventListener: () => undefined
	});
	vi.stubGlobal('BroadcastChannel', undefined);
	go(true);
	send = vi.fn(async () => undefined);
	memory = memoryOutboxStore();
	outbox = open();
});

afterEach(() => {
	outbox.stop();
	outbox.reset();
	vi.restoreAllMocks();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('with a server', () => {
	it('keeps an item on the device before it sends it, and forgets it afterwards', async () => {
		send.mockImplementation(async (item) => expect(memory.rows.has(item.id)).toBe(true));
		expect(await put('m1')).toBe('sent');
		expect(sentIds()).toEqual(['m1']);
		expect(memory.rows.size).toBe(0);
		expect(outbox.items).toEqual([]);
	});

	it('sends the changes of the diary first, but does not wait for them forever', async () => {
		mocks.drainEverything.mockReturnValue(new Promise(() => undefined));
		const sent = put('m1');
		await vi.advanceTimersByTimeAsync(4_900);
		expect(send).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(200);
		expect(await sent).toBe('sent');
	});

	it('sends one item of a lane after the other, and lanes side by side', async () => {
		const release = new Map<string, () => void>();
		send.mockImplementation(
			(item) => new Promise((resolve) => void release.set(item.id, () => resolve()))
		);
		const all = Promise.all([put('a1'), put('a2'), put('b1', 'b')]);
		await vi.advanceTimersByTimeAsync(0);
		expect(sentIds()).toEqual(['a1', 'b1']);
		expect(outbox.stateOf('a2')).toBe('sending');
		release.get('a1')!();
		await vi.advanceTimersByTimeAsync(0);
		expect(sentIds()).toEqual(['a1', 'b1', 'a2']);
		release.get('a2')!();
		release.get('b1')!();
		expect(await all).toEqual(['sent', 'sent', 'sent']);
	});

	it('answers after the time a caller has, while the item goes on', async () => {
		let release!: () => void;
		send.mockImplementation(() => new Promise((resolve) => (release = resolve)));
		const result = put('m1', 'a', 8_000);
		await vi.advanceTimersByTimeAsync(8_000);
		expect(await result).toBe('waiting');
		expect(outbox.stateOf('m1')).toBe('sending');
		release();
		await vi.advanceTimersByTimeAsync(0);
		expect(outbox.items).toEqual([]);
	});
});

describe('without one', () => {
	it('keeps items while offline and sends them in order once the connection is back', async () => {
		go(false);
		await outbox.start();
		expect(await put('m1')).toBe('waiting');
		expect(await put('m2')).toBe('waiting');
		expect(outbox.stateOf('m1')).toBe('waiting');
		expect(send).not.toHaveBeenCalled();
		go(true);
		listeners.get('online')!();
		await vi.advanceTimersByTimeAsync(0);
		expect(sentIds()).toEqual(['m1', 'm2']);
		expect(memory.rows.size).toBe(0);
	});

	it('sends what an earlier session left', async () => {
		go(false);
		await put('m1');
		await put('m2');
		go(true);
		const restarted = open();
		await restarted.start();
		expect(sentIds()).toEqual(['m1', 'm2']);
		restarted.stop();
	});

	it('keeps trying through an outage, at least once a minute, without ever giving up', async () => {
		send.mockRejectedValue(unreachable());
		expect(await put('m1')).toBe('waiting');
		expect(getSyncState().serverDown).toBe(true);
		await vi.advanceTimersByTimeAsync(60 * 60_000);
		expect(send.mock.calls.length).toBeGreaterThan(55);
		expect(outbox.stateOf('m1')).toBe('waiting');
		expect(mocks.captureException).not.toHaveBeenCalled();
		send.mockResolvedValue(undefined);
		await vi.advanceTimersByTimeAsync(61_000);
		expect(outbox.items).toEqual([]);
		expect(getSyncState().serverDown).toBe(false);
	});

	it('sends everything that waits when something new is written', async () => {
		send.mockRejectedValue(failure(502));
		for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(0);
		await put('m1');
		await vi.advanceTimersByTimeAsync(120_000);
		send.mockClear();
		send.mockResolvedValue(undefined);
		expect(await put('m2')).toBe('sent');
		expect(sentIds()).toEqual(['m1', 'm2']);
	});

	it('waits as long as a rate limit says', async () => {
		send.mockRejectedValueOnce(failure(429, 30));
		await put('m1');
		await vi.advanceTimersByTimeAsync(29_000);
		expect(send).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(send).toHaveBeenCalledTimes(2);
		expect(getSyncState().serverDown).toBe(false);
	});

	it('asks for a new sign-in and keeps the item when the session ended', async () => {
		send.mockRejectedValueOnce(failure(401));
		expect(await put('m1')).toBe('waiting');
		expect(getSyncState().authRequired).toBe(true);
	});

	it('still sends what the device has no room for, and says that it is not kept', async () => {
		memory.store.put = async () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
		expect(await put('m1')).toBe('sent');
		send.mockRejectedValueOnce(unreachable());
		expect(await put('m2')).toBe('waiting');
		expect(outbox.isSaved('m2')).toBe(false);
		await outbox.reload();
		expect(outbox.stateOf('m2')).toBe('waiting');
		expect(mocks.captureException).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ level: 'warning' })
		);
	});
});

describe('refusals', () => {
	it('keeps a refused item and what was written after it until the user decides', async () => {
		send.mockRejectedValueOnce(failure(400));
		expect(await put('m1')).toBe('refused');
		expect(await put('m2')).toBe('waiting');
		expect(outbox.find('m1')?.refusal).toEqual({ code: 'E400' });
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(sentIds()).toEqual(['m1']);
		expect(await outbox.retry('m1', { text: 'better' })).toBe('sent');
		expect(send.mock.calls[1][0].payload).toEqual({ text: 'better' });
		expect(sentIds()).toEqual(['m1', 'm1', 'm2']);
	});

	it('goes on with the next one where the order does not matter', async () => {
		outbox.handle('chat', sender({ holdsLane: false }));
		send.mockRejectedValueOnce(failure(400));
		expect(await put('m1')).toBe('refused');
		expect(await put('m2')).toBe('sent');
		expect(outbox.items.map((item) => item.id)).toEqual(['m1']);
	});

	it('lets the rest go once a refused item was taken back', async () => {
		send.mockRejectedValueOnce(failure(400));
		await put('m1');
		await put('m2');
		await outbox.remove('m1');
		await vi.advanceTimersByTimeAsync(0);
		expect(sentIds()).toEqual(['m1', 'm2']);
	});

	it('blames an item for a server error only while the server is well', async () => {
		send.mockRejectedValue(failure(500));
		mocks.serverIsHealthy.mockResolvedValue(false);
		await put('m1');
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(outbox.stateOf('m1')).toBe('waiting');
		mocks.serverIsHealthy.mockResolvedValue(true);
		await vi.advanceTimersByTimeAsync(2 * 60_000);
		expect(outbox.find('m1')?.refusal).toEqual({ code: 'E500' });
	});

	it('tells about a refusal nobody waited for', async () => {
		const late = vi.fn();
		outbox.onRefusedLate = late;
		send.mockRejectedValueOnce(unreachable());
		await put('m1');
		send.mockRejectedValueOnce(failure(400));
		await vi.advanceTimersByTimeAsync(5_000);
		expect(late).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'm1' }));

		const own = vi.fn();
		outbox.handle('chat', sender({ refusedLate: own }));
		outbox.reset();
		send.mockRejectedValueOnce(unreachable());
		await put('m2');
		send.mockRejectedValueOnce(failure(400));
		await vi.advanceTimersByTimeAsync(5_000);
		expect(own).toHaveBeenCalledOnce();
		expect(late).toHaveBeenCalledOnce();
	});
});

describe('changing and sharing', () => {
	it('does not send an item that is being changed, and goes on when it is released', async () => {
		send.mockRejectedValueOnce(unreachable());
		await put('m1');
		await outbox.hold('m1', 15 * 60_000);
		await outbox.retryNow();
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(send).toHaveBeenCalledOnce();
		await outbox.release('m1');
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('sends a held item when nobody releases it', async () => {
		send.mockRejectedValueOnce(unreachable());
		await put('m1');
		await outbox.hold('m1', 15 * 60_000);
		await vi.advanceTimersByTimeAsync(16 * 60_000);
		expect(outbox.items).toEqual([]);
	});

	it('leaves an item another tab sent meanwhile, and says so', async () => {
		const goneElsewhere = vi.fn();
		outbox.handle('chat', sender({ goneElsewhere }));
		send.mockRejectedValueOnce(unreachable());
		await put('m1');
		memory.rows.delete('m1');
		await vi.advanceTimersByTimeAsync(5_000);
		expect(send).toHaveBeenCalledOnce();
		expect(outbox.items).toEqual([]);
		expect(goneElsewhere).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'm1' }));
	});

	it('loads what sends a kind only once something of it waits', async () => {
		const lazy = createOutbox(memory.store);
		const load = vi.fn(async () => lazy.handle('ai-task', sender()));
		lazy.loadWith('ai-task', load);
		await lazy.start();
		expect(load).not.toHaveBeenCalled();
		await lazy.submit({ id: 't1', kind: 'ai-task', lane: 'tasks', payload: {} });
		expect(load).toHaveBeenCalledOnce();
		expect(sentIds()).toEqual(['t1']);
		lazy.stop();
	});
});
