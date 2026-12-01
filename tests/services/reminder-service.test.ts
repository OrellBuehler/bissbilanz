import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../../src/lib/db/index';
import type { DexieReminder } from '../../src/lib/db/types';

vi.mock('$lib/api/client', () => ({
	api: { GET: async () => ({ response: new Response(null, { status: 500 }) }) }
}));

const { reminderService } = await import('../../src/lib/services/reminder-service.svelte');

const reminder = (id: string, time: string, kind: DexieReminder['kind']): DexieReminder => ({
	id,
	userId: 'u',
	kind,
	mealType: kind === 'meal' ? 'Lunch' : null,
	time,
	weekdays: [0, 1, 2, 3, 4, 5, 6],
	enabled: true,
	createdAt: null,
	updatedAt: null
});

const firstValue = <T>(observable: {
	subscribe: (o: { next: (v: T) => void; error: (e: unknown) => void }) => {
		unsubscribe: () => void;
	};
}) =>
	new Promise<T>((resolve, reject) => {
		const sub = observable.subscribe({
			next: (value) => {
				resolve(value);
				queueMicrotask(() => sub.unsubscribe());
			},
			error: reject
		});
	});

beforeEach(async () => {
	await db.reminders.clear();
});

describe('reminderService.reminders', () => {
	test('lists the local reminders earliest first', async () => {
		await db.reminders.bulkPut([
			reminder('c', '22:30', 'sleep'),
			reminder('a', '07:30', 'weight'),
			reminder('b', '12:30', 'meal'),
			reminder('d', '07:30', 'meal')
		]);
		const rows = await firstValue<DexieReminder[]>(reminderService.reminders());
		expect(rows.map((r) => r.id)).toEqual(['d', 'a', 'b', 'c']);
	});
});
