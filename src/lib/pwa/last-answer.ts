import { error } from '@sveltejs/kit';
import { version } from '$app/env';
import { snapshots } from '$lib/db/snapshots';
import { isOutage } from '$lib/outbox/outbox.svelte';
import { getSyncState } from '$lib/stores/sync-state.svelte';

/** After this a page shows its copy, and a later answer only renews it. */
const PATIENCE_MS = 4_000;

/** An answer has the shape its build expects, so another build does not use it. */
type Copy<T> = { version: string; answer: T };

/**
 * Figures only the server calculates. `load` is for a page: the server's answer, or the last
 * one while it cannot be reached or takes its time. `renew` only takes a new copy.
 */
export function lastAnswer<T>(name: string, ask: () => Promise<T>) {
	const key = `page:${name}`;

	async function renew(): Promise<T> {
		const answer = await ask();
		await snapshots.write(key, { version, answer } satisfies Copy<T>);
		return answer;
	}

	async function load(): Promise<T> {
		const asked = renew().catch((cause: unknown) => {
			if (cause instanceof TypeError) error(503, 'Failed to load');
			throw cause;
		});
		const patience = navigator.onLine && !getSyncState().serverDown ? PATIENCE_MS : 0;
		const soon = await Promise.race([
			asked.then(
				(answer) => ({ answer }),
				(cause: unknown) => {
					if (isOutage(cause)) return null;
					throw cause;
				}
			),
			new Promise<null>((resolve) => setTimeout(() => resolve(null), patience))
		]);
		if (soon) return soon.answer;
		const copy = await snapshots.read<Copy<T>>(key);
		return copy?.version === version ? copy.answer : asked;
	}

	return { load, renew };
}
