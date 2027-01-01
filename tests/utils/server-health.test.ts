import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { awaitServer, checkServer, watchRequest } from '$lib/stores/server-health';
import { getSyncState, setServerDown } from '$lib/stores/sync-state.svelte';

let health: () => Promise<Response>;
const fetchStub = vi.fn((..._args: [string, RequestInit?]) => health());
const well = async () => new Response('{"ok":true}');
const unwell = async () => new Response('{"ok":false}', { status: 503 });

const hanging = (signal: AbortSignal) =>
	new Promise<Response>((_, reject) => {
		const giveUp = () => reject(signal.reason as Error);
		if (signal.aborted) giveUp();
		signal.addEventListener('abort', giveUp);
	});

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	setServerDown(false);
	health = well;
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('checkServer', () => {
	test('asks once for everyone who wants to know', async () => {
		health = unwell;
		expect(await Promise.all([checkServer(), checkServer()])).toEqual([false, false]);
		expect(fetchStub).toHaveBeenCalledOnce();
		expect(getSyncState().serverDown).toBe(true);
		health = well;
		expect(await checkServer()).toBe(true);
		expect(getSyncState().serverDown).toBe(false);
	});

	test('without a connection the server is not what is missing', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		health = () => Promise.reject(new TypeError('Failed to fetch'));
		expect(await checkServer()).toBe(false);
		expect(getSyncState().serverDown).toBe(false);
	});
});

describe('watchRequest', () => {
	test('leaves a request the server answers alone', async () => {
		const response = new Response('{}', { status: 400 });
		expect(await watchRequest(async () => response)).toBe(response);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(fetchStub).not.toHaveBeenCalled();
	});

	test.each([
		['a proxy without a server', async () => new Response('', { status: 502 })],
		['a refused connection', () => Promise.reject(new TypeError('Failed to fetch'))]
	])('%s is checked before the app says so', async (_name, run) => {
		await watchRequest(run).catch((error: unknown) => expect(error).toBeInstanceOf(TypeError));
		await checkServer();
		expect(getSyncState().serverDown).toBe(false);
		health = unwell;
		await watchRequest(run).catch((error: unknown) => expect(error).toBeInstanceOf(TypeError));
		await checkServer();
		expect(getSyncState().serverDown).toBe(true);
	});

	test('gives up like without a connection when nobody is there', async () => {
		health = unwell;
		const request = expect(watchRequest(hanging)).rejects.toThrow(TypeError);
		await vi.advanceTimersByTimeAsync(8_000);
		await request;
		expect(getSyncState().serverDown).toBe(true);
	});

	test('waits on for a slow answer of a server that is well, and for an upload in any case', async () => {
		let signal: AbortSignal | undefined;
		const run = (given: AbortSignal) => {
			signal = given;
			return hanging(given);
		};
		void watchRequest(run);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(signal?.aborted).toBe(false);
		health = unwell;
		void watchRequest(run, { patient: true });
		await vi.advanceTimersByTimeAsync(60_000);
		expect(signal?.aborted).toBe(false);
	});

	test('passes on that the caller gave up, also afterwards while the body is read', async () => {
		const caller = new AbortController();
		let signal: AbortSignal | undefined;
		await watchRequest(
			async (given) => {
				signal = given;
				return new Response('{}');
			},
			{ signal: caller.signal }
		);
		caller.abort();
		expect(signal?.aborted).toBe(true);
		await expect(watchRequest(hanging, { signal: caller.signal })).rejects.toBeDefined();
	});
});

describe('awaitServer', () => {
	test('says the connection is back once the server answers', async () => {
		const win = new EventTarget();
		const back = vi.fn();
		win.addEventListener('online', back);
		vi.stubGlobal('window', win);
		health = unwell;
		const stop = awaitServer();
		await vi.advanceTimersByTimeAsync(45_000);
		expect(back).not.toHaveBeenCalled();
		health = well;
		await vi.advanceTimersByTimeAsync(15_000);
		expect(back).toHaveBeenCalledOnce();
		stop();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(back).toHaveBeenCalledOnce();
	});
});
