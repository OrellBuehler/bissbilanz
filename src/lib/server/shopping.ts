import { and, asc, eq } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { shoppingItems, shoppingPrefs } from '$lib/server/schema';
import {
	shoppingItemUpdateSchema,
	shoppingItemUpsertSchema,
	shoppingPrefSetSchema
} from '$lib/server/validation';
import { withValidation } from '$lib/server/errors';
import { lwwGuard, lwwStamp } from '$lib/server/sync/conflict';
import type { Result } from '$lib/server/types';

const itemColumns = {
	id: shoppingItems.id,
	name: shoppingItems.name,
	key: shoppingItems.key,
	amount: shoppingItems.amount,
	unit: shoppingItems.unit,
	count: shoppingItems.count,
	category: shoppingItems.category,
	fromPlan: shoppingItems.fromPlan,
	uses: shoppingItems.uses,
	checked: shoppingItems.checked,
	createdAt: shoppingItems.createdAt,
	updatedAt: shoppingItems.updatedAt
};

const prefColumns = {
	key: shoppingPrefs.key,
	name: shoppingPrefs.name,
	category: shoppingPrefs.category,
	pantry: shoppingPrefs.pantry
};

const selectItems = (userId: string) =>
	getDB()
		.select(itemColumns)
		.from(shoppingItems)
		.where(eq(shoppingItems.userId, userId))
		.orderBy(asc(shoppingItems.createdAt), asc(shoppingItems.id));

const selectPrefs = (userId: string) =>
	getDB()
		.select(prefColumns)
		.from(shoppingPrefs)
		.where(eq(shoppingPrefs.userId, userId))
		.orderBy(asc(shoppingPrefs.key));

export type ShoppingItemView = Awaited<ReturnType<typeof selectItems>>[number];
export type ShoppingPrefView = Awaited<ReturnType<typeof selectPrefs>>[number];

export const getShoppingList = async (userId: string) => {
	const [items, prefs] = await Promise.all([selectItems(userId), selectPrefs(userId)]);
	return { items, prefs };
};

export const upsertShoppingItem = (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<ShoppingItemView | undefined>> =>
	withValidation(shoppingItemUpsertSchema, payload, async (data) => {
		const stamp = lwwStamp(clientEditedAt);
		const values = {
			userId,
			name: data.name,
			key: data.key,
			amount: data.amount ?? null,
			unit: data.unit ?? null,
			count: data.count ?? null,
			category: data.category,
			fromPlan: data.fromPlan,
			uses: data.uses,
			checked: data.checked,
			updatedAt: stamp
		};
		const [row] = await getDB()
			.insert(shoppingItems)
			.values({ ...values, ...(data.id ? { id: data.id } : {}), createdAt: stamp })
			.onConflictDoUpdate({
				target: shoppingItems.id,
				set: values,
				setWhere: and(
					eq(shoppingItems.userId, userId),
					lwwGuard(shoppingItems.updatedAt, clientEditedAt)
				)
			})
			.returning(itemColumns);
		return row;
	});

export const updateShoppingItem = (
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<ShoppingItemView | undefined>> =>
	withValidation(shoppingItemUpdateSchema, payload, async (data) => {
		const [row] = await getDB()
			.update(shoppingItems)
			.set({ ...data, updatedAt: lwwStamp(clientEditedAt) })
			.where(
				and(
					eq(shoppingItems.id, id),
					eq(shoppingItems.userId, userId),
					lwwGuard(shoppingItems.updatedAt, clientEditedAt)
				)
			)
			.returning(itemColumns);
		return row;
	});

export const deleteShoppingItem = async (userId: string, id: string): Promise<boolean> => {
	const [deleted] = await getDB()
		.delete(shoppingItems)
		.where(and(eq(shoppingItems.id, id), eq(shoppingItems.userId, userId)))
		.returning({ id: shoppingItems.id });
	return !!deleted;
};

/** Stores what the list should remember; an absent field keeps its value, null clears it. */
export const setShoppingPref = (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<ShoppingPrefView | undefined>> =>
	withValidation(shoppingPrefSetSchema, payload, async ({ key, ...fields }) => {
		const values = { ...fields, updatedAt: lwwStamp(clientEditedAt) };
		const [row] = await getDB()
			.insert(shoppingPrefs)
			.values({ userId, key, ...values })
			.onConflictDoUpdate({
				target: [shoppingPrefs.userId, shoppingPrefs.key],
				set: values,
				setWhere: lwwGuard(shoppingPrefs.updatedAt, clientEditedAt)
			})
			.returning(prefColumns);
		return row;
	});
