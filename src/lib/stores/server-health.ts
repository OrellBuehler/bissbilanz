import { browser } from '$app/env';
import { isServerDownStatus } from './offline-queue';
import { setServerDown } from './sync-state.svelte';

const HEALTH_TIMEOUT_MS = 5_000;
const SLOW_MS = 8_000;
const PROBE_MS = 15_000;

/** Whether the server and its database answer, so an error is about the request and not an outage. */
export async function serverIsHealthy(): Promise<boolean> {
	return fetch('/api/health', {
		cache: 'no-store',
		signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS)
	}).then(
		(response) => response.ok,
		() => false
	);
}

let check: Promise<boolean> | null = null;

/** Finds out whether the server is there, and lets the app know. One check at a time. */
export function checkServer(): Promise<boolean> {
	check ??= serverIsHealthy()
		.then((healthy) => {
			setServerDown(!healthy && navigator.onLine);
			return healthy;
		})
		.finally(() => {
			check = null;
		});
	return check;
}

/**
 * Runs a request and notices when there is no server behind it. A machine that is switched off
 * does not refuse a connection, and browsers wait minutes for it: such a request fails like one
 * without a connection, unless it is `patient` (an upload, which may just be slow).
 */
export async function watchRequest(
	run: (signal: AbortSignal) => Promise<Response>,
	options: { signal?: AbortSignal | null; patient?: boolean } = {}
): Promise<Response> {
	const abort = new AbortController();
	const outer = options.signal;
	const forward = () => abort.abort(outer?.reason);
	if (outer?.aborted) forward();
	else outer?.addEventListener('abort', forward, { once: true });
	const slow = setTimeout(() => {
		void checkServer().then((healthy) => {
			if (!healthy && !options.patient) abort.abort(new TypeError('The server does not answer'));
		});
	}, SLOW_MS);
	try {
		const response = await run(abort.signal);
		if (isServerDownStatus(response.status)) void checkServer();
		return response;
	} catch (error) {
		if (error instanceof TypeError && navigator.onLine) void checkServer();
		throw error;
	} finally {
		clearTimeout(slow);
	}
}

/**
 * Asks a server that is down until it answers again, and then tells the app what the browser
 * says when a connection is back. Returns what stops it.
 */
export function awaitServer(): () => void {
	if (!browser) return () => undefined;
	const timer = setInterval(() => {
		void checkServer().then((healthy) => {
			if (healthy) window.dispatchEvent(new Event('online'));
		});
	}, PROBE_MS);
	return () => clearInterval(timer);
}
