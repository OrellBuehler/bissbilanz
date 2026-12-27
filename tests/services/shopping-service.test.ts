import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '$lib/db';
import type { DexieShoppingItem } from '$lib/db/types';

const h = vi.hoisted(() => ({ get: null as unknown }));

vi.mock('$lib/api/client', () => ({
	api: {
		GET: async () => ({ data: h.get ?? undefined, response: new Response(null, { status: 200 }) })
	}
}));

const { shoppingService } = await import('$lib/services/shopping-service.svelte');

const item = (id: string, over: Partial<DexieShoppingItem> = {}): DexieShoppingItem => ({
	id,
	name: id,
	key: id,
	amount: 100,
	unit: 'g',
	count: null,
	category: 'produce',
	fromPlan: true,
	uses: [],
	checked: false,
	createdAt: '2026-12-27T10:00:00.000Z',
	updatedAt: '2026-12-27T10:00:00.000Z',
	...over
});

const queued = async () =>
	(await db.syncQueue.orderBy('id').toArray()).map((q) => ({
		method: q.method,
		url: q.url,
		body: JSON.parse(q.body),
		id: q.affectedId
	}));

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: false });
	h.get = null;
	await Promise.all(db.tables.map((table) => table.clear()));
});

describe('shopping list offline', () => {
	test('a typed line becomes an item in the department the list remembers', async () => {
		await db.shoppingPrefs.put({ key: 'name:mehl', name: null, category: 'pantry', pantry: null });

		expect(await shoppingService.add('500 g Mehl')).toBe(true);
		expect(await shoppingService.add('  ')).toBe(false);

		const [row] = await db.shoppingItems.toArray();
		expect(row).toMatchObject({ name: 'Mehl', amount: 500, unit: 'g', category: 'pantry' });
		expect(await queued()).toMatchObject([
			{ method: 'POST', url: '/api/shopping/items', id: row.id, body: { fromPlan: false } }
		]);
	});

	test('remembering a name keeps what was remembered before', async () => {
		await db.shoppingPrefs.put({ key: 'name:reis', name: null, category: 'pantry', pantry: null });

		await shoppingService.setPref('name:reis', { pantry: true });

		expect(await db.shoppingPrefs.get('name:reis')).toMatchObject({
			category: 'pantry',
			pantry: true
		});
		expect(await queued()).toMatchObject([
			{ method: 'PUT', id: 'name:reis', body: { key: 'name:reis', pantry: true } }
		]);
	});

	test('applying a rebuild removes, updates and creates, without the ticked state', async () => {
		await db.shoppingItems.bulkPut([item('gone'), item('more')]);
		const { createdAt: _c, updatedAt: _u, ...fresh } = item('new');
		const {
			createdAt: _c2,
			updatedAt: _u2,
			...more
		} = item('more', {
			amount: 250,
			uses: [{ date: '2026-12-28', mealType: 'Lunch', name: null, amount: 0, count: null }]
		});

		await shoppingService.apply({ create: [fresh], update: [more], remove: ['gone'], open: 2 });

		expect((await db.shoppingItems.toArray()).map((i) => i.id).sort()).toEqual(['more', 'new']);
		const writes = await queued();
		expect(writes.map((w) => w.method)).toEqual(['DELETE', 'PATCH', 'POST']);
		expect(writes[1].body).not.toHaveProperty('checked');
		expect(writes[1].body.uses[0].amount).toBeNull();
	});

	test('a refresh keeps items and remembered things that are still to be sent', async () => {
		await db.shoppingItems.bulkPut([item('old'), item('ticked')]);
		await db.shoppingPrefs.put({ key: 'name:old', name: null, category: 'other', pantry: null });
		await shoppingService.update('ticked', { checked: true });
		await shoppingService.setPref('name:mine', { pantry: true });
		vi.stubGlobal('navigator', { onLine: true });
		h.get = { items: [item('ticked'), item('theirs')], prefs: [] };

		await shoppingService.refresh();

		const rows = await db.shoppingItems.toArray();
		expect(rows.map((i) => i.id).sort()).toEqual(['theirs', 'ticked']);
		expect(rows.find((i) => i.id === 'ticked')?.checked).toBe(true);
		expect((await db.shoppingPrefs.toArray()).map((p) => p.key)).toEqual(['name:mine']);
	});
});
