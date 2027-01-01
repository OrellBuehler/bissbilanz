import 'zod-openapi';
import { z } from 'zod';
import { isCalendarDate } from '$lib/import/csv';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { servingUnitValues } from '$lib/units';
import { scheduleTypeValues } from '$lib/supplement-units';
import { reminderKindValues } from '$lib/server/schema';
import {
	activityCaloriesSourceValues,
	MAX_ACTIVITY_CALORIES,
	MAX_WATER_ML
} from './day-properties';
import { scheduleRuleSchema } from './supplements';
import {
	trainingExerciseWriteSchema,
	trainingGoalWriteSchema,
	trainingMeasurementWriteSchema,
	trainingPlanWriteSchema,
	trainingSessionWriteSchema
} from './training';

const uuid = z.string().uuid();
const isoDate = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.refine(isCalendarDate, 'Invalid calendar date');
const instant = z.string().datetime({ offset: true });
const text = (max: number) => z.string().max(max);
const optionalText = (max: number) => text(max).nullish();

const nutrientShape = Object.fromEntries(
	ALL_NUTRIENT_KEYS.map((key) => [key, z.number().min(0).nullish()])
) as Record<string, z.ZodTypeAny>;

export const importFoodSchema = z.object({
	id: uuid,
	name: text(200),
	brand: optionalText(200),
	kind: z.enum(['food', 'supplement']).default('food'),
	servingSize: z.number().positive(),
	servingUnit: z.enum(servingUnitValues),
	calories: z.number().min(0),
	protein: z.number().min(0),
	carbs: z.number().min(0),
	fat: z.number().min(0),
	fiber: z.number().min(0),
	...nutrientShape,
	barcode: optionalText(64),
	isFavorite: z.boolean().nullish(),
	rating: z.number().int().min(1).max(5).nullish(),
	ratingNote: optionalText(500),
	nutriScore: z.enum(['a', 'b', 'c', 'd', 'e']).nullish(),
	novaGroup: z.number().int().min(1).max(4).nullish(),
	ingredientsText: optionalText(10000),
	createdAt: z.string().nullish()
});

export const importRecipeSchema = z.object({
	id: uuid,
	name: text(200),
	totalServings: z.number().positive(),
	isFavorite: z.boolean().nullish(),
	rating: z.number().int().min(1).max(5).nullish(),
	ratingNote: optionalText(500),
	cookedWeight: z.number().positive().nullish(),
	createdAt: z.string().nullish()
});

export const importRecipeIngredientSchema = z.object({
	id: uuid.optional(),
	recipeId: uuid,
	foodId: uuid,
	quantity: z.number().positive(),
	servingUnit: z.enum(servingUnitValues),
	sortOrder: z.number().int().min(0).default(0)
});

export const importRecipeStepSchema = z.object({
	id: uuid.optional(),
	recipeId: uuid,
	sortOrder: z.number().int().min(0).default(0),
	text: z.string().trim().min(1).max(2000)
});

export const importSupplementSchema = z.object({
	id: uuid,
	name: text(200),
	scheduleType: z.enum(scheduleTypeValues),
	scheduleDays: z.array(z.number().int().min(0).max(6)).nullish(),
	scheduleStartDate: isoDate.nullish(),
	scheduleRule: scheduleRuleSchema,
	isActive: z.boolean().nullish(),
	sortOrder: z.number().int().nullish(),
	timeOfDay: optionalText(20),
	reminderTimes: z
		.array(z.string().regex(/^\d{2}:\d{2}$/))
		.max(6)
		.nullish()
});

export const importSupplementIngredientSchema = z.object({
	id: uuid.optional(),
	supplementId: uuid,
	foodId: uuid,
	servings: z.number().positive(),
	sortOrder: z.number().int().min(0).default(0)
});

export const importEntrySchema = z.object({
	id: uuid,
	date: isoDate,
	eatenAt: instant.nullish(),
	mealType: text(50).min(1),
	servings: z.number().positive(),
	notes: optionalText(2000),
	foodId: uuid.nullish(),
	recipeId: uuid.nullish(),
	supplementId: uuid.nullish(),
	quickName: optionalText(200),
	quickCalories: z.number().min(0).nullish(),
	quickProtein: z.number().min(0).nullish(),
	quickCarbs: z.number().min(0).nullish(),
	quickFat: z.number().min(0).nullish(),
	quickFiber: z.number().min(0).nullish(),
	quickNutrients: z.record(z.string(), z.number()).nullish()
});

export const importWeightEntrySchema = z.object({
	id: uuid.optional(),
	entryDate: isoDate,
	weightKg: z.number().positive().max(500),
	loggedAt: z.string().nullish(),
	notes: optionalText(2000)
});

export const importSleepEntrySchema = z.object({
	id: uuid.optional(),
	entryDate: isoDate,
	durationMinutes: z.number().int().positive().max(1440),
	quality: z.number().min(1).max(10),
	bedtime: z.string().nullish(),
	wakeTime: z.string().nullish(),
	wakeUps: z.number().int().min(0).nullish(),
	sleepLatencyMinutes: z.number().int().min(0).nullish(),
	deepSleepMinutes: z.number().int().min(0).nullish(),
	lightSleepMinutes: z.number().int().min(0).nullish(),
	remSleepMinutes: z.number().int().min(0).nullish(),
	source: optionalText(50),
	notes: optionalText(2000),
	loggedAt: z.string().nullish()
});

export const importDayPropertySchema = z.object({
	date: isoDate,
	isFastingDay: z.boolean(),
	notes: optionalText(2000),
	waterMl: z.number().int().min(0).max(MAX_WATER_ML).nullish(),
	activityCalories: z.number().int().min(0).max(MAX_ACTIVITY_CALORIES).nullish(),
	activityCaloriesSource: z.enum(activityCaloriesSourceValues).nullish(),
	activityNote: optionalText(200)
});

export const importReminderSchema = z.object({
	id: uuid,
	kind: z.enum(reminderKindValues),
	mealType: optionalText(50),
	time: z.string().regex(/^\d{2}:\d{2}$/),
	weekdays: z.array(z.number().int().min(0).max(6)).min(1),
	enabled: z.boolean().nullish()
});

const trainingId = { id: uuid.toLowerCase() };

/**
 * The subset of a Bissbilanz export archive that can be restored. Unknown keys
 * (profile, identities, preferences, AI tasks, images) are ignored rather than
 * rejected so a full export file stays importable.
 */
export const importArchiveSchema = z.object({
	formatVersion: z.number().int().optional(),
	foods: z.array(importFoodSchema).optional(),
	recipes: z.array(importRecipeSchema).optional(),
	recipeIngredients: z.array(importRecipeIngredientSchema).optional(),
	recipeSteps: z.array(importRecipeStepSchema).optional(),
	supplements: z.array(importSupplementSchema).optional(),
	supplementIngredients: z.array(importSupplementIngredientSchema).optional(),
	entries: z.array(importEntrySchema).optional(),
	weightEntries: z.array(importWeightEntrySchema).optional(),
	sleepEntries: z.array(importSleepEntrySchema).optional(),
	dayProperties: z.array(importDayPropertySchema).optional(),
	reminders: z.array(importReminderSchema).optional(),
	// Read by the Go server only.
	trainingSessions: z.array(trainingSessionWriteSchema.safeExtend(trainingId)).optional(),
	trainingPlans: z.array(trainingPlanWriteSchema.safeExtend(trainingId)).optional(),
	trainingGoals: z.array(trainingGoalWriteSchema.safeExtend(trainingId)).optional(),
	trainingExercises: z.array(trainingExerciseWriteSchema.safeExtend(trainingId)).optional(),
	trainingMeasurements: z.array(trainingMeasurementWriteSchema.safeExtend(trainingId)).optional()
});

export type ImportArchive = z.infer<typeof importArchiveSchema>;

export const importFormatSchema = z.enum(['archive', 'weight-csv', 'sleep-csv']);
export type ImportFormat = z.infer<typeof importFormatSchema>;

export const importModeSchema = z.enum(['preview', 'commit']);
export type ImportMode = z.infer<typeof importModeSchema>;
