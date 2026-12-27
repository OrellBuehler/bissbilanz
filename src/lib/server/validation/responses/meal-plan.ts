import 'zod-openapi';
import { z } from 'zod';
import { servingUnitSchema } from '$lib/units';

const plannedMealSchema = z
	.object({
		id: z.string().uuid(),
		date: z.string(),
		mealType: z.string(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		servings: z.number(),
		people: z.number().int(),
		cookedServings: z.number().nullable(),
		leftoverOfId: z.string().uuid().nullable(),
		quickName: z.string().nullable(),
		quickCalories: z.number().nullable(),
		quickProtein: z.number().nullable(),
		quickCarbs: z.number().nullable(),
		quickFat: z.number().nullable(),
		quickFiber: z.number().nullable(),
		name: z.string(),
		brand: z.string().nullable(),
		calories: z.number().nullable().meta({
			description:
				'Per serving, like the other nutrients. Null when unknown, as for a keyword without calories.'
		}),
		protein: z.number().nullable(),
		carbs: z.number().nullable(),
		fat: z.number().nullable(),
		fiber: z.number().nullable(),
		servingSize: z.number().nullable(),
		servingUnit: servingUnitSchema.nullable(),
		recipeServings: z.number().nullable().meta({
			description: 'Servings the recipe makes; null for anything else.'
		}),
		imageUrl: z.string().nullable(),
		rating: z.number().int().nullable(),
		logged: z.boolean().meta({ description: 'A diary entry was logged from this meal.' }),
		createdAt: z.string(),
		updatedAt: z.string()
	})
	.meta({ id: 'PlannedMeal' });

export const mealPlanResponseSchema = z
	.object({ meals: z.array(plannedMealSchema) })
	.meta({ id: 'MealPlanResponse' });

export const plannedMealResponseSchema = z
	.object({ meal: plannedMealSchema })
	.meta({ id: 'PlannedMealResponse' });
