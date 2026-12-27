import 'zod-openapi';
import { z } from 'zod';

const amountSchema = z.number().positive().max(1_000_000);

export const shoppingUseSchema = z
	.object({
		date: z.iso.date(),
		mealType: z.string().min(1).max(50),
		name: z.string().max(200).nullable(),
		amount: amountSchema.nullable(),
		count: amountSchema.nullable()
	})
	.meta({ id: 'ShoppingUseInput' });

const shoppingItemFields = {
	name: z.string().trim().min(1).max(200),
	key: z.string().trim().min(1).max(200).meta({
		description: 'Normalized name of the food it stands for; what the list remembers goes by it.'
	}),
	amount: amountSchema.nullish().meta({ description: 'Grams or millilitres in all.' }),
	unit: z.enum(['g', 'ml']).nullish(),
	count: amountSchema.nullish().meta({ description: 'Number of servings or pieces.' }),
	category: z.string().trim().min(1).max(100).meta({
		description:
			'Department (produce, bakery, chilled, frozen, pantry, drinks, snacks, household, other) or order:<brand>. Clients show an unknown one as other.'
	}),
	fromPlan: z.boolean(),
	uses: z.array(shoppingUseSchema).max(200),
	checked: z.boolean()
};

export const shoppingItemUpsertSchema = z
	.object({
		id: z.string().uuid().optional(),
		...shoppingItemFields,
		fromPlan: shoppingItemFields.fromPlan.default(false),
		uses: shoppingItemFields.uses.default([]),
		checked: shoppingItemFields.checked.default(false)
	})
	.meta({ id: 'ShoppingItemUpsert' });

export const shoppingItemUpdateSchema = z
	.object(shoppingItemFields)
	.partial()
	.meta({ id: 'ShoppingItemUpdate' });

export const shoppingPrefSetSchema = z
	.object({
		key: z
			.string()
			.min(6)
			.max(210)
			.regex(/^(name|brand):\S/, 'Expected name:<name> or brand:<brand>'),
		name: z.string().trim().min(1).max(200).nullish(),
		category: z.string().trim().min(1).max(100).nullish(),
		pantry: z.boolean().nullish()
	})
	.meta({ id: 'ShoppingPrefSet' });
