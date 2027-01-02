import { error } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
	values: new Map<string, unknown>(),
	serverDown: false,
	version: 'one'
}));
vi.mock('$app/env', () => ({
	browser: true,
	get version() {
		return h.version;
	}
}));
vi.mock('$lib/db/snapshots', () => ({
	snapshots: {
		read: async (key: string) => h.values.get(key) ?? null,
		write: async (key: string, value: unknown) => void h.values.set(key, value)
	}
}));
vi.mock('$lib/outbox/outbox.svelte', () => ({
	isOutage: (cause: { status?: number }) => cause instanceof TypeError || cause.status === 503
}));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	getSyncState: () => ({ serverDown: h.serverDown })
}));

import { lastAnswer } from '$lib/pwa/last-answer';

const silent = () => new Promise<never>(() => undefined);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout'] });
	vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	h.values.clear();
	h.serverDown = false;
	h.version = 'one';
});

describe('lastAnswer', () => {
	test('gives what the server says and falls back to it during an outage', async () => {
		const ask = vi.fn(async () => 1);
		const page = lastAnswer('weight', ask);
		expect(await page.load()).toBe(1);
		ask.mockImplementation(async () => 2);
		expect(await page.load()).toBe(2);
		ask.mockImplementation(async () => error(503, 'down'));
		expect(await page.load()).toBe(2);
		ask.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await page.load()).toBe(2);
	});

	test('gives a refusal to the page, also beside a copy', async () => {
		const ask = vi.fn(async () => 1);
		const page = lastAnswer('weight', ask);
		await page.load();
		ask.mockImplementation(async () => error(404, 'gone'));
		await expect(page.load()).rejects.toMatchObject({ status: 404 });
	});

	test('without a copy, or with one of another build, says that the server is missing', async () => {
		const ask = vi.fn(async () => 1);
		const page = lastAnswer('weight', ask);
		ask.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(page.load()).rejects.toMatchObject({ status: 503 });
		await page.load();
		h.version = 'two';
		ask.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(page.load()).rejects.toMatchObject({ status: 503 });
	});

	test('waits four seconds for a silent server, and not at all for one known to be down', async () => {
		const ask = vi.fn(async () => 1);
		const page = lastAnswer('weight', ask);
		await page.load();
		ask.mockImplementation(silent);
		const shown = vi.fn();
		void page.load().then(shown);
		await vi.advanceTimersByTimeAsync(3_900);
		expect(shown).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(200);
		expect(shown).toHaveBeenCalledWith(1);

		h.serverDown = true;
		const next = page.load();
		await vi.advanceTimersByTimeAsync(0);
		expect(await next).toBe(1);
	});

	test('waits as long as it takes when there is nothing else to show', async () => {
		let answer = (_value: number): void => undefined;
		const page = lastAnswer('weight', () => new Promise<number>((resolve) => (answer = resolve)));
		const shown = page.load();
		await vi.advanceTimersByTimeAsync(20_000);
		answer(7);
		expect(await shown).toBe(7);
	});
});
