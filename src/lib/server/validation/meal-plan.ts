import 'zod-openapi';
import { z } from 'zod';
import { normalizeMealType } from '$lib/utils/meals';

const planDateSchema = z.iso.date().refine((date) => date >= '1900-01-01' && date <= '2100-12-31', {
	message: 'Date must be between 1900-01-01 and 2100-12-31'
});

const plannedMealFields = {
	date: planDateSchema,
	mealType: z.string().min(1).max(50).transform(normalizeMealType),
	foodId: z.string().uuid().nullish(),
	recipeId: z.string().uuid().nullish(),
	servings: z.number().positive().max(1000),
	people: z.number().int().min(1).max(50),
	cookedServings: z.number().positive().max(1000).nullish().meta({
		description:
			'Servings cooked in one go when that is more than this meal eats; null when only this meal is cooked.'
	}),
	leftoverOfId: z.string().uuid().nullish().meta({
		description:
			'The planned meal that cooked this one. Leftovers are not cooked or bought again. An id that no longer exists is stored as null.'
	}),
	quickName: z.string().trim().min(1).max(200).nullish(),
	quickCalories: z.number().nonnegative().nullish(),
	quickProtein: z.number().nonnegative().nullish(),
	quickCarbs: z.number().nonnegative().nullish(),
	quickFat: z.number().nonnegative().nullish(),
	quickFiber: z.number().nonnegative().nullish()
};

const sources = (value: {
	foodId?: string | null;
	recipeId?: string | null;
	quickName?: string | null;
}) => [value.foodId, value.recipeId, value.quickName].filter(Boolean).length;

export const plannedMealUpsertSchema = z
	.object({
		id: z.string().uuid().optional(),
		...plannedMealFields,
		servings: plannedMealFields.servings.default(1),
		people: plannedMealFields.people.default(1)
	})
	.refine((value) => sources(value) === 1, {
		message: 'Exactly one of foodId, recipeId or quickName is required'
	})
	.meta({ id: 'PlannedMealUpsert' });

export const plannedMealUpdateSchema = z
	.object(plannedMealFields)
	.partial()
	.refine((value) => sources(value) <= 1, {
		message: 'Only one of foodId, recipeId or quickName can be set'
	})
	.meta({ id: 'PlannedMealUpdate' });

export const MAX_PLAN_RANGE_DAYS = 400;

export const mealPlanRangeSchema = z
	.object({ from: planDateSchema, to: planDateSchema })
	.refine((range) => range.from <= range.to, { message: 'from must not be after to' })
	.refine(
		(range) => (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 < MAX_PLAN_RANGE_DAYS,
		{ message: `The range is limited to ${MAX_PLAN_RANGE_DAYS} days` }
	);
