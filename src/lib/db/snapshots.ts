import * as Sentry from '@sentry/sveltekit';
import { db } from '$lib/db';

const warn = (error: unknown, context: string, key: string) =>
	Sentry.captureException(error, { level: 'warning', extra: { context, key } });

/**
 * Last answers of the server, to read while it cannot be reached. A copy that cannot be
 * read or kept (full disk, private window) never stops the caller.
 */
export const snapshots = {
	async read<T>(key: string): Promise<T | null> {
		try {
			return ((await db.snapshots.get(key))?.value as T | undefined) ?? null;
		} catch (error) {
			warn(error, 'snapshots.read', key);
			return null;
		}
	},

	async write(key: string, value: unknown): Promise<void> {
		try {
			await db.snapshots.put({ key, value, savedAt: Date.now() });
		} catch (error) {
			warn(error, 'snapshots.write', key);
		}
	},

	async drop(key: string): Promise<void> {
		try {
			await db.snapshots.delete(key);
		} catch (error) {
			warn(error, 'snapshots.drop', key);
		}
	},

	/** Keeps the newest copies under a prefix. */
	async prune(prefix: string, keep: number): Promise<void> {
		try {
			const keys = await db.snapshots.where('key').startsWith(prefix).primaryKeys();
			if (keys.length <= keep) return;
			const rows = await db.snapshots.where('key').startsWith(prefix).sortBy('savedAt');
			await db.snapshots.bulkDelete(rows.slice(0, rows.length - keep).map((row) => row.key));
		} catch (error) {
			warn(error, 'snapshots.prune', prefix);
		}
	}
};

export type Snapshots = typeof snapshots;
