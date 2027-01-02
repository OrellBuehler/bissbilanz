import type { Snapshots } from '$lib/db/snapshots';
import type { OutboxItem, OutboxStore } from '$lib/outbox/types';

/** The outbox's table in memory; `rows` is what the device would still have after a restart. */
export const memoryOutboxStore = () => {
	const rows = new Map<string, OutboxItem>();
	const store: OutboxStore = {
		all: async () => [...rows.values()],
		get: async (id) => rows.get(id),
		put: async (item) => void rows.set(item.id, structuredClone(item)),
		remove: async (ids) => ids.forEach((id) => rows.delete(id))
	};
	return { rows, store };
};

export const memorySnapshots = () => {
	const values = new Map<string, unknown>();
	const snapshots: Snapshots = {
		read: async <T>(key: string) => (values.get(key) as T | undefined) ?? null,
		write: async (key, value) => void values.set(key, structuredClone(value)),
		drop: async (key) => void values.delete(key),
		prune: async () => undefined
	};
	return { values, snapshots };
};
