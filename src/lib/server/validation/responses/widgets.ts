import 'zod-openapi';
import { z } from 'zod';

export const widgetInstallationResponseSchema = z
	.object({
		installationId: z.string().uuid(),
		hasPushToken: z.boolean(),
		/** Whether this server sends widget pushes at all (APNs key configured). */
		pushEnabled: z.boolean()
	})
	.meta({ id: 'WidgetInstallationResponse' });

const widgetTotalsSchema = z
	.object({
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number()
	})
	.meta({ id: 'WidgetSummaryTotals' });

const widgetGoalsSchema = z
	.object({
		calorieGoal: z.number(),
		proteinGoal: z.number(),
		carbGoal: z.number(),
		fatGoal: z.number(),
		fiberGoal: z.number()
	})
	.meta({ id: 'WidgetSummaryGoals' });

const widgetMealSchema = z
	.object({ mealType: z.string(), calories: z.number() })
	.meta({ id: 'WidgetSummaryMeal' });

const widgetWeightSchema = z
	.object({ weightKg: z.number(), entryDate: z.string() })
	.meta({ id: 'WidgetSummaryWeight' });

export const widgetSummaryResponseSchema = z
	.object({
		date: z.string(),
		totals: widgetTotalsSchema,
		/** The day's goals with the activity credit applied; null when none are set. */
		goals: widgetGoalsSchema.nullable(),
		meals: z.array(widgetMealSchema),
		latestWeight: widgetWeightSchema.nullable()
	})
	.meta({ id: 'WidgetSummaryResponse' });
