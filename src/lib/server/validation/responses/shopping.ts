import 'zod-openapi';
import { z } from 'zod';

const shoppingItemUseSchema = z
	.object({
		date: z.string(),
		mealType: z.string(),
		name: z.string().nullable().meta({
			description: 'The recipe it is for; null for a food planned as such.'
		}),
		amount: z.number().nullable(),
		count: z.number().nullable()
	})
	.meta({ id: 'ShoppingItemUse' });

const shoppingItemSchema = z
	.object({
		id: z.string().uuid(),
		name: z.string(),
		key: z.string(),
		amount: z.number().nullable(),
		unit: z.string().nullable().meta({ description: 'g or ml' }),
		count: z.number().nullable(),
		category: z.string(),
		fromPlan: z.boolean(),
		uses: z.array(shoppingItemUseSchema),
		checked: z.boolean(),
		createdAt: z.string(),
		updatedAt: z.string()
	})
	.meta({ id: 'ShoppingItem' });

const shoppingPrefSchema = z
	.object({
		key: z.string(),
		name: z.string().nullable(),
		category: z.string().nullable(),
		pantry: z.boolean().nullable()
	})
	.meta({ id: 'ShoppingPref' });

export const shoppingListResponseSchema = z
	.object({ items: z.array(shoppingItemSchema), prefs: z.array(shoppingPrefSchema) })
	.meta({ id: 'ShoppingListResponse' });

export const shoppingItemResponseSchema = z
	.object({ item: shoppingItemSchema })
	.meta({ id: 'ShoppingItemResponse' });

export const shoppingPrefResponseSchema = z
	.object({ pref: shoppingPrefSchema })
	.meta({ id: 'ShoppingPrefResponse' });
