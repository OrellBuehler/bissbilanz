import { liveQuery } from 'dexie';
import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { db } from '$lib/db';
import { api } from '$lib/api/client';
import { ownShoppingItem, type ShoppingChanges } from '$lib/meal-plan/shopping';
import type { ShoppingItem } from '$lib/meal-plan/types';
import { pendingIdsFor } from '$lib/stores/offline-queue';
import { refreshTable, withOfflineFallback } from './base';
import type { components } from '$lib/api/generated/schema';
import type { DexieShoppingItem, DexieShoppingPref } from '$lib/db/types';

export type ShoppingItemPatch = components['schemas']['ShoppingItemUpdate'];
export type ShoppingPrefPatch = Omit<components['schemas']['ShoppingPrefSet'], 'key'>;

function items() {
	return liveQuery(async () =>
		(await db.shoppingItems.toArray()).sort(
			(a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
		)
	);
}

function prefs() {
	return liveQuery(() => db.shoppingPrefs.toArray());
}

async function replacePrefs(rows: DexieShoppingPref[]) {
	const pending = await pendingIdsFor('shoppingPrefs');
	const keys = new Set(rows.map((pref) => pref.key));
	await db.transaction('rw', db.shoppingPrefs, async () => {
		const stale = ((await db.shoppingPrefs.toCollection().primaryKeys()) as string[]).filter(
			(key) => !keys.has(key) && !pending.has(key)
		);
		await db.shoppingPrefs.bulkDelete(stale);
		await db.shoppingPrefs.bulkPut(rows.filter((pref) => !pending.has(pref.key)));
	});
}

async function refresh(): Promise<void> {
	if (!browser) return;
	await refreshTable<DexieShoppingItem>({
		table: db.shoppingItems,
		syncTableName: 'shoppingItems',
		fetchServer: async () => {
			const { data } = await api.GET('/api/shopping');
			if (!data) return null;
			await replacePrefs(data.prefs);
			return data.items as DexieShoppingItem[];
		}
	});
}

/** A use of next to nothing rounds to 0, which the server does not take. */
const sentUses = (uses: ShoppingItem['uses'] = []) =>
	uses.map((use) => ({ ...use, amount: use.amount || null, count: use.count || null }));

async function create(item: ShoppingItem) {
	const now = new Date().toISOString();
	await db.shoppingItems.put({ ...item, createdAt: now, updatedAt: now });
	const body = { ...item, uses: sentUses(item.uses) };

	return withOfflineFallback(() => api.POST('/api/shopping/items', { body }), {
		onSuccess: async (data) => {
			if (data?.item) await db.shoppingItems.put(data.item as DexieShoppingItem);
		},
		revert: async () => {
			await db.shoppingItems.delete(item.id);
			await refresh();
		},
		method: 'POST',
		url: '/api/shopping/items',
		body,
		affectedTable: 'shoppingItems',
		affectedId: item.id
	});
}

/** Adds what was typed into the add field; false for an empty line. */
async function add(text: string): Promise<boolean> {
	const item = ownShoppingItem(text, crypto.randomUUID(), await db.shoppingPrefs.toArray());
	if (!item) return false;
	await create(item);
	return true;
}

async function update(id: string, patch: ShoppingItemPatch) {
	await db.shoppingItems.update(id, {
		...(patch as Partial<DexieShoppingItem>),
		updatedAt: new Date().toISOString()
	});
	const body = patch.uses ? { ...patch, uses: sentUses(patch.uses) } : patch;

	return withOfflineFallback(
		() => api.PATCH('/api/shopping/items/{id}', { params: { path: { id } }, body }),
		{
			onSuccess: async (data) => {
				if (data?.item) await db.shoppingItems.put(data.item as DexieShoppingItem);
			},
			revert: refresh,
			method: 'PATCH',
			url: `/api/shopping/items/${id}`,
			body,
			affectedTable: 'shoppingItems',
			affectedId: id
		}
	);
}

async function remove(id: string) {
	await db.shoppingItems.delete(id);

	return withOfflineFallback(
		() => api.DELETE('/api/shopping/items/{id}', { params: { path: { id } } }),
		{
			revert: refresh,
			method: 'DELETE',
			url: `/api/shopping/items/${id}`,
			body: {},
			affectedTable: 'shoppingItems',
			affectedId: id
		}
	);
}

async function setPref(key: string, patch: ShoppingPrefPatch) {
	const existing = await db.shoppingPrefs.get(key);
	await db.shoppingPrefs.put({
		name: null,
		category: null,
		pantry: null,
		...existing,
		...patch,
		key
	});
	const body = { key, ...patch };

	return withOfflineFallback(() => api.PUT('/api/shopping/prefs', { body }), {
		onSuccess: async (data) => {
			if (data?.pref) await db.shoppingPrefs.put(data.pref);
		},
		revert: () => refresh().catch((err) => Sentry.captureException(err)),
		method: 'PUT',
		url: '/api/shopping/prefs',
		body,
		affectedTable: 'shoppingPrefs',
		affectedId: key
	});
}

/** Writes what rebuilding the list from the plan asks for. */
async function apply(changes: ShoppingChanges): Promise<void> {
	for (const id of changes.remove) await remove(id);
	for (const item of changes.update) {
		const { id, fromPlan: _fromPlan, checked: _checked, ...patch } = item;
		await update(id, patch);
	}
	for (const item of changes.create) await create(item);
}

export const shoppingService = {
	items,
	prefs,
	refresh,
	create,
	add,
	update,
	delete: remove,
	setPref,
	apply
};
