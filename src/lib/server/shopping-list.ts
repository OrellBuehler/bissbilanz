import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ascendingIds } from '$lib/server/ascending-ids';
import { getDB } from '$lib/server/db';
import {
	foods,
	recipeIngredients,
	recipes,
	shoppingItems,
	shoppingPrefs,
	users
} from '$lib/server/schema';
import { foodLabelsExpr } from '$lib/server/food-labels';
import { listPlannedMealsWithLeftovers } from '$lib/server/meal-plan';
import { getShoppingList, setShoppingPref, updateShoppingItem } from '$lib/server/shopping';
import { ownShoppingItem, rebuildShoppingList } from '$lib/meal-plan/shopping';
import type { ShoppingItem } from '$lib/meal-plan/types';
import { withValidation } from '$lib/server/errors';
import { shoppingItemUpsertSchema } from '$lib/server/validation/shopping';
import type { Result } from '$lib/server/types';

const itemValues = (item: ShoppingItem) => ({
	name: item.name,
	key: item.key,
	amount: item.amount,
	unit: item.unit,
	count: item.count,
	category: item.category,
	fromPlan: item.fromPlan,
	uses: item.uses,
	checked: item.checked
});

/** Rebuilds the shopping list of a user from what is planned in a period. */
export const buildShoppingList = async (
	userId: string,
	period: { from: string; to: string; today: string }
) =>
	getDB().transaction(async (tx) => {
		// Two rebuilds at once would both add the same items.
		await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');

		const meals = await listPlannedMealsWithLeftovers(userId, period.from, period.to, tx);
		const recipeIds = [...new Set(meals.flatMap((meal) => meal.recipeId ?? []))];
		const recipeRows = recipeIds.length
			? await tx
					.select({ id: recipes.id, name: recipes.name, totalServings: recipes.totalServings })
					.from(recipes)
					.where(and(eq(recipes.userId, userId), inArray(recipes.id, recipeIds)))
			: [];
		const ingredients = recipeRows.length
			? await tx
					.select({
						recipeId: recipeIngredients.recipeId,
						foodId: recipeIngredients.foodId,
						quantity: recipeIngredients.quantity,
						servingUnit: recipeIngredients.servingUnit
					})
					.from(recipeIngredients)
					.where(
						inArray(
							recipeIngredients.recipeId,
							recipeRows.map((recipe) => recipe.id)
						)
					)
					.orderBy(asc(recipeIngredients.sortOrder))
			: [];
		const foodIds = [
			...new Set([
				...meals.flatMap((meal) => meal.foodId ?? []),
				...ingredients.map((ingredient) => ingredient.foodId)
			])
		];
		const foodRows = foodIds.length
			? await tx
					.select({
						id: foods.id,
						name: foods.name,
						brand: foods.brand,
						servingSize: foods.servingSize,
						servingUnit: foods.servingUnit,
						labels: foodLabelsExpr
					})
					.from(foods)
					.where(and(eq(foods.userId, userId), inArray(foods.id, foodIds)))
			: [];
		const prefs = await tx.select().from(shoppingPrefs).where(eq(shoppingPrefs.userId, userId));
		const items = await tx
			.select()
			.from(shoppingItems)
			.where(eq(shoppingItems.userId, userId))
			.orderBy(asc(shoppingItems.createdAt), asc(shoppingItems.id))
			// A tick that arrives now waits, so it is not overwritten with what was read here.
			.for('update');

		const changes = rebuildShoppingList({
			...period,
			meals,
			foods: foodRows,
			recipes: recipeRows.map((recipe) => ({
				...recipe,
				ingredients: ingredients.filter((ingredient) => ingredient.recipeId === recipe.id)
			})),
			prefs,
			items: items.map((item) => ({
				id: item.id,
				...itemValues(item as ShoppingItem)
			})),
			// At most one new item per food a meal needs.
			ids: ascendingIds(meals.length + ingredients.length + items.length)
		});

		const now = new Date();
		if (changes.create.length) {
			await tx.insert(shoppingItems).values(
				changes.create.map((item) => ({
					id: item.id,
					userId,
					...itemValues(item),
					createdAt: now,
					updatedAt: now
				}))
			);
		}
		for (const item of changes.update) {
			await tx
				.update(shoppingItems)
				.set({ ...itemValues(item), updatedAt: now })
				.where(and(eq(shoppingItems.id, item.id), eq(shoppingItems.userId, userId)));
		}
		if (changes.remove.length) {
			await tx
				.delete(shoppingItems)
				.where(and(eq(shoppingItems.userId, userId), inArray(shoppingItems.id, changes.remove)));
		}
		return {
			created: changes.create.length,
			updated: changes.update.length,
			removed: changes.remove.length
		};
	});

const textsSchema = z.object({
	items: z.array(z.string().trim().min(1).max(200)).min(1).max(50)
});

/** Adds items the user names in free text, like the add field of the list. */
export const addShoppingItems = (userId: string, texts: unknown): Promise<Result<ShoppingItem[]>> =>
	withValidation(textsSchema, { items: texts }, async (data) => {
		const { prefs } = await getShoppingList(userId);
		const ids = ascendingIds(data.items.length);
		const items = data.items.flatMap(
			(text, index) => ownShoppingItem(text, ids[index], prefs) ?? []
		);
		z.array(shoppingItemUpsertSchema).parse(items);
		await getDB()
			.insert(shoppingItems)
			.values(items.map((item) => ({ id: item.id, userId, ...itemValues(item) })));
		return items;
	});

/**
 * Changes an item and, as the apps do, remembers a new department (and the new
 * name of an item from the plan) so the next rebuild keeps it.
 */
export const editShoppingItem = async (
	userId: string,
	id: string,
	patch: { name?: string; category?: string } & Record<string, unknown>
) => {
	const result = await updateShoppingItem(userId, id, patch);
	if (!result.success || !result.data) return result;
	const item = result.data;
	const name = item.fromPlan ? patch.name?.trim() : undefined;
	const category = patch.category?.trim();
	if (name || category) {
		const pref = await setShoppingPref(userId, { key: `name:${item.key}`, name, category });
		if (!pref.success) return pref;
	}
	return result;
};
