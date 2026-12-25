import 'zod-openapi';
import { z } from 'zod';
import { NIACIN_EQUIVALENTS_BASIS } from '$lib/analytics/niacin-equivalents';
import { NUTRIENT_REFERENCE_SETS } from '$lib/analytics/nutrient-reference-sets';

const dailyWeightFoodSchema = z
	.object({
		date: z.string(),
		calories: z.number().nullable(),
		weightKg: z.number().nullable(),
		movingAvg: z.number().nullable()
	})
	.meta({ id: 'DailyWeightFood' });

const dailyNutrientsSchema = z
	.object({
		date: z.string(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number()
	})
	.meta({ id: 'DailyNutrients' });

const mealTimingEntrySchema = z
	.object({
		date: z.string(),
		mealType: z.string(),
		eatenAt: z.string(),
		foodId: z.string().nullable(),
		recipeId: z.string().nullable(),
		calories: z.number(),
		foodName: z.string(),
		supplement: z.boolean().optional().meta({
			description:
				'Whether the entry logs a supplement rather than something eaten. Leave those out of meal times and eating windows.'
		})
	})
	.meta({ id: 'MealTimingEntry' });

export const weightFoodResponseSchema = z
	.object({
		data: z.array(dailyWeightFoodSchema)
	})
	.meta({ id: 'WeightFoodResponse' });

export const nutrientsDailyResponseSchema = z
	.object({
		data: z.array(dailyNutrientsSchema)
	})
	.meta({ id: 'NutrientsDailyResponse' });

export const mealTimingResponseSchema = z
	.object({
		data: z.array(mealTimingEntrySchema)
	})
	.meta({ id: 'MealTimingResponse' });

const sleepFoodCorrelationEntrySchema = z
	.object({
		date: z.string(),
		eveningCalories: z.number().nullable(),
		sleepDurationMinutes: z.number().int(),
		sleepQuality: z.number().int()
	})
	.meta({ id: 'SleepFoodCorrelationEntry' });

const foodDiversityEntrySchema = z
	.object({
		date: z.string(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		foodName: z.string(),
		novaGroup: z.number().int().nullable()
	})
	.meta({ id: 'FoodDiversityEntry' });

export const foodDiversityResponseSchema = z
	.object({
		data: z.array(foodDiversityEntrySchema)
	})
	.meta({ id: 'FoodDiversityResponse' });

const extendedNutrientEntrySchema = z
	.object({
		date: z.string(),
		mealType: z.string(),
		eatenAt: z.string(),
		foodId: z.string().uuid().nullable(),
		recipeId: z.string().uuid().nullable(),
		foodName: z.string(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		novaGroup: z.number().int().nullable(),
		omega3: z.number().nullable(),
		omega6: z.number().nullable(),
		sodium: z.number().nullable(),
		caffeine: z.number().nullable(),
		saturatedFat: z.number().nullable(),
		transFat: z.number().nullable(),
		vitaminC: z.number().nullable(),
		vitaminD: z.number().nullable(),
		vitaminE: z.number().nullable(),
		alcohol: z.number().nullable(),
		addedSugars: z.number().nullable()
	})
	.meta({ id: 'ExtendedNutrientEntry' });

export const nutrientsExtendedResponseSchema = z
	.object({
		data: z.array(extendedNutrientEntrySchema)
	})
	.meta({ id: 'NutrientsExtendedResponse' });

export const sleepFoodCorrelationResponseSchema = z
	.object({
		data: z.array(sleepFoodCorrelationEntrySchema)
	})
	.meta({ id: 'SleepFoodCorrelationResponse' });

const nutrientContributorSchema = z
	.object({
		foodId: z.string().nullable(),
		recipeId: z.string().nullable(),
		name: z.string(),
		totalAmount: z.number(),
		sharePct: z.number(),
		timesLogged: z.number()
	})
	.meta({ id: 'NutrientContributor' });

const nutrientGapSchema = z
	.object({
		key: z.string(),
		label: z.string(),
		unit: z.string(),
		avgIntake: z.number().meta({
			description:
				'The mean amount logged per measured day, in unit. For niacin (vitaminB3) that is preformed niacin; see assessedIntake.'
		}),
		assessedIntake: z.number().optional().meta({
			description:
				'Present only where pct, verdict and deficitPerDay were computed from an estimate instead of avgIntake: for niacin (vitaminB3), the mean estimated niacin equivalents (NE) per measured day, in unit (niacin + protein in g / 6). Both reference tables are in niacin equivalents. A day with no niacin data is not measured, whatever its protein. topContributors still rank foods by preformed niacin.'
		}),
		intakeBasis: z
			.string()
			.optional()
			.meta({
				description:
					"What assessedIntake is: 'niacin_equivalents'. Absent when the verdict used avgIntake. Treat an unknown value like an absent one.",
				'x-extensible-enum': [NIACIN_EQUIVALENTS_BASIS]
			}),
		lowerBound: z.boolean().optional().meta({
			description:
				'True where a supplement carried the nutrient but too little of the logged food did: avgIntake (and assessedIntake) is then everything known over every logged day, so the real intake is at least that, pct is a minimum and deficitPerDay a maximum. The verdict is likely_adequate or above_limit when that minimum already reaches the target or limit, else no_conclusion. Absent otherwise.'
		}),
		daysMeasured: z.number().meta({ description: 'The number of days the averages are over.' }),
		coverageAvg: z.number(),
		target: z.number(),
		targetLow: z.number(),
		targetHigh: z.number(),
		referenceType: z.enum(['rda', 'ai', 'cdrr']),
		referenceSource: z.enum(['iom', 'user_goal']).meta({
			description:
				"'iom': the target is a value of the reference table named by referenceSet; 'user_goal': the user's fiber or sodium goal."
		}),
		referenceSet: z
			.string()
			.nullable()
			.optional()
			.meta({
				description:
					"The reference set the target came from: 'us', 'ch' or 'custom'. Can differ from the report's referenceSet where that set has no value for the nutrient (it falls back to 'us'). Null when the target is the user's goal. Treat an unknown value like 'us'.",
				'x-extensible-enum': [...NUTRIENT_REFERENCE_SETS]
			}),
		pct: z.number(),
		pctLow: z.number(),
		pctHigh: z.number(),
		verdict: z.enum([
			'likely_adequate',
			'uncertain',
			'likely_inadequate',
			'no_conclusion',
			'above_limit',
			'depends_on_sex'
		]),
		deficitPerDay: z.number(),
		topContributors: z.array(nutrientContributorSchema)
	})
	.meta({ id: 'NutrientGap' });

const unmeasuredNutrientSchema = z
	.object({
		key: z.string(),
		label: z.string(),
		unit: z.string(),
		reason: z.enum(['no_data', 'low_coverage']),
		coverageAvg: z.number()
	})
	.meta({ id: 'UnmeasuredNutrient' });

export const nutrientGapsResponseSchema = z
	.object({
		startDate: z.string(),
		endDate: z.string(),
		days: z.number(),
		daysLogged: z.number(),
		avgCalories: z.number(),
		minCoverage: z.number(),
		biologicalSex: z.enum(['male', 'female']).nullable(),
		biologicalSexSource: z.enum(['argument', 'preference', 'unknown']),
		referenceSet: z
			.string()
			.optional()
			.meta({
				description:
					"The user's micronutrient reference set (nutrientReferenceSet preference): 'us' (US Dietary Reference Intakes), 'ch' (Swiss FSVO values) or 'custom' (the user's own values). Treat an absent or unknown value as 'us'.",
				'x-extensible-enum': [...NUTRIENT_REFERENCE_SETS]
			}),
		nutrients: z.array(nutrientGapSchema),
		unmeasured: z.array(unmeasuredNutrientSchema),
		summary: z.record(z.string(), z.number())
	})
	.meta({ id: 'NutrientGapsResponse' });
