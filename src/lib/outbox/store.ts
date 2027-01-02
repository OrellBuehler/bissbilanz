import { db } from '$lib/db';
import type { OutboxStore } from './types';

export const dexieOutboxStore: OutboxStore = {
	all: () => db.outbox.toArray(),
	get: (id) => db.outbox.get(id),
	put: async (item) => {
		await db.outbox.put(item);
	},
	remove: (ids) => db.outbox.bulkDelete(ids)
};
