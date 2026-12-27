import 'zod-openapi';
import { z } from 'zod';
import { servingUnitSchema } from '$lib/units';

const plannedMealIdSchema = z.string().uuid().nullable().optional().meta({
	description: 'The planned meal this entry was logged from; null for any other entry.'
});

const entryListItemSchema = z
	.object({
		id: z.string().uuid(),
		mealType: z.string(),
		servings: z.number(),
		notes: z.string().nullable(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		quickName: z.string().nullable(),
		quickCalories: z.number().nullable(),
		quickProtein: z.number().nullable(),
		quickCarbs: z.number().nullable(),
		quickFat: z.number().nullable(),
		quickFiber: z.number().nullable(),
		quickNutrients: z.record(z.string(), z.number()).nullable(),
		foodName: z.string().nullable(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		imageUrl: z.string().nullable(),
		eatenAt: z.string(),
		createdAt: z.string().optional(),
		plannedMealId: plannedMealIdSchema,
		servingSize: z.number().nullable(),
		servingUnit: servingUnitSchema.nullable()
	})
	.meta({ id: 'EntryListItem' });

const entryRawSchema = z
	.object({
		id: z.string().uuid(),
		userId: z.string().uuid(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		date: z.string(),
		mealType: z.string(),
		servings: z.number(),
		notes: z.string().nullable(),
		quickName: z.string().nullable(),
		quickCalories: z.number().nullable(),
		quickProtein: z.number().nullable(),
		quickCarbs: z.number().nullable(),
		quickFat: z.number().nullable(),
		quickFiber: z.number().nullable(),
		quickNutrients: z.record(z.string(), z.number()).nullable(),
		eatenAt: z.string(),
		createdAt: z.string().optional(),
		updatedAt: z.string().optional(),
		plannedMealId: plannedMealIdSchema,
		supplementId: z.string().uuid().nullable().optional().meta({
			description:
				'The supplement whose log created this entry; null for any other entry and once that supplement is deleted.'
		})
	})
	.meta({ id: 'Entry' });

const entryRangeSchema = z
	.object({
		id: z.string().uuid(),
		date: z.string(),
		mealType: z.string(),
		servings: z.number(),
		notes: z.string().nullable(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		supplementId: z.string().uuid().nullable(),
		eatenAt: z.string(),
		createdAt: z.string().nullable().optional(),
		plannedMealId: plannedMealIdSchema,
		quickName: z.string().nullable(),
		quickCalories: z.number().nullable(),
		quickProtein: z.number().nullable(),
		quickCarbs: z.number().nullable(),
		quickFat: z.number().nullable(),
		quickFiber: z.number().nullable(),
		quickNutrients: z.record(z.string(), z.number()).nullable(),
		servingSize: z.number().nullable(),
		servingUnit: servingUnitSchema.nullable(),
		foodName: z.string().nullable(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number()
	})
	.meta({ id: 'EntryRangeItem' });

export const entriesListResponseSchema = z
	.object({
		entries: z.array(entryListItemSchema),
		total: z.number().int()
	})
	.meta({ id: 'EntriesListResponse' });

export const entryResponseSchema = z
	.object({
		entry: entryRawSchema
	})
	.meta({ id: 'EntryResponse' });

export const entriesCopyResponseSchema = z
	.object({
		entries: z.array(entryRawSchema),
		count: z.number().int()
	})
	.meta({ id: 'EntriesCopyResponse' });

export const entriesRangeResponseSchema = z
	.object({
		entries: z.array(entryRangeSchema)
	})
	.meta({ id: 'EntriesRangeResponse' });
