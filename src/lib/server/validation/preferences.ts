import 'zod-openapi';
import * as Sentry from '@sentry/sveltekit';
import { z } from 'zod';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { INSIGHT_CARD_IDS, MAX_PINNED_INSIGHTS } from '$lib/insights/card-ids';
import { aiTaskProcessorKindValues } from '$lib/server/schema';
import { TODAY_HERO_FIGURES } from '$lib/utils/today-hero';
import {
	NUTRIENT_REFERENCE_SETS,
	REFERENCE_KEYS,
	customReferenceMax
} from '$lib/analytics/nutrient-reference-sets';
import {
	EFFORT_PROMPTS,
	EFFORT_SCALES,
	MAX_HEART_RATE_SOURCES,
	TRAINING_NOTES
} from '$lib/training/preferences';

const timeStringSchema = z.string().regex(/^\d{2}:\d{2}$/);

const customNutrientReferencesSchema = z
	.record(z.string(), z.number().positive())
	.superRefine((values, ctx) => {
		const entries = Object.entries(values);
		if (entries.length > REFERENCE_KEYS.length) {
			ctx.addIssue({ code: 'custom', message: `At most ${REFERENCE_KEYS.length} values` });
			return;
		}
		for (const [key, value] of entries) {
			const max = customReferenceMax(key);
			if (max === null) {
				ctx.addIssue({ code: 'custom', path: [key], message: 'Unknown nutrient key' });
			} else if (value > max) {
				ctx.addIssue({ code: 'custom', path: [key], message: `At most ${max}` });
			}
		}
	});

export const favoriteMealTimeframeInputSchema = z
	.object({
		mealType: z.string().min(1).max(100),
		customMealTypeId: z.string().uuid().nullable().optional(),
		startTime: timeStringSchema,
		endTime: timeStringSchema
	})
	.strict()
	.meta({ id: 'FavoriteMealTimeframeInput' });

export const preferencesUpdateSchema = z
	.object({
		showChartWidget: z.boolean().optional(),
		showFavoritesWidget: z.boolean().optional(),
		showSupplementsWidget: z.boolean().optional(),
		showWeightWidget: z.boolean().optional(),
		showMealBreakdownWidget: z.boolean().optional(),
		showTopFoodsWidget: z.boolean().optional(),
		showSleepWidget: z.boolean().optional(),
		showFastingWidget: z.boolean().optional(),
		showDayPropertiesWidget: z.boolean().optional(),
		showWaterWidget: z.boolean().optional(),
		showActivityWidget: z.boolean().optional(),
		showNotesWidget: z.boolean().optional(),
		showRecipeSuggestionsWidget: z.boolean().optional(),
		showRatingPromptWidget: z.boolean().optional().meta({
			description:
				"Whether Today may ask 'How was it?' about yesterday's biggest unrated food or recipe. True by default."
		}),
		widgetOrder: z
			.array(
				z.enum([
					'fasting',
					'water',
					'activity',
					'notes',
					'day-properties',
					'chart',
					'streaks',
					'favorites',
					'recipe-suggestions',
					'supplements',
					'weight',
					'meal-breakdown',
					'top-foods',
					'sleep',
					'training',
					'summary',
					'daylog'
				])
			)
			.optional(),
		startPage: z.enum(['dashboard', 'favorites']).optional(),
		favoriteTapAction: z.enum(['instant', 'picker']).optional(),
		favoriteMealAssignmentMode: z.enum(['time_based', 'ask_meal']).optional(),
		favoriteMealTimeframes: z.array(favoriteMealTimeframeInputSchema).max(50).optional(),
		mealOrder: z.array(z.string().min(1).max(100)).max(50).optional(),
		pinnedInsights: z.array(z.enum(INSIGHT_CARD_IDS)).max(MAX_PINNED_INSIGHTS).optional(),
		visibleNutrients: z
			.array(z.string().refine((v) => ALL_NUTRIENT_KEYS.includes(v), 'Invalid nutrient key'))
			.optional(),
		locale: z.enum(['en', 'de']).optional(),
		caloricLagDaysOverride: z.number().int().min(1).max(7).nullable().optional(),
		waterGoalMl: z.coerce.number().int().min(250).max(10000).nullable().optional(),
		biologicalSex: z.enum(['male', 'female']).nullable().optional(),
		// Raises that day's macro goals by the activityCalories logged in
		// day_properties. See $lib/utils/activity-goals.ts for the formula.
		activityGoalAdjustment: z.boolean().optional(),
		activityCreditPercent: z.number().int().min(0).max(100).optional(),
		todayHeroFigure: z.enum(TODAY_HERO_FIGURES).optional().meta({
			description:
				"The big number on Today: calories left ('remaining', the default), calories eaten so far ('eaten') or the day's activity-adjusted calorie goal ('budget')."
		}),
		nutrientReferenceSet: z.enum(NUTRIENT_REFERENCE_SETS).optional().meta({
			description:
				"The micronutrient reference values the insights compare intake with: the US Dietary Reference Intakes ('us', the default), the Swiss reference values of the FSVO ('ch'; a nutrient without a Swiss value uses the US one) or the user's own values ('custom', from customNutrientReferences; a nutrient without one uses the US value)."
		}),
		customNutrientReferences: customNutrientReferencesSchema.nullable().optional().meta({
			description:
				"The user's own reference values, used while nutrientReferenceSet is 'custom': nutrient key (a key of the reference table, e.g. 'vitaminD', 'iron', 'fiber') to a positive amount in that nutrient's unit (g, mg or µg, as the nutrient gaps report names it), the same for both sexes, at most 100 times the larger US value. Niacin (vitaminB3) is an amount of niacin equivalents (mg NE), compared with the intake estimated as niacin plus protein in g / 6. Replaces the whole stored map; null clears it. The map is kept when another set is chosen."
		}),
		trainingEnabled: z.boolean().optional().meta({
			description: 'Shows the workout module. Off by default.'
		}),
		showTrainingWidget: z.boolean().optional().meta({
			description:
				"Shows the workout card on Today while trainingEnabled is on. Off by default. Its place is the 'training' key of widgetOrder."
		}),
		effortPrompt: z.enum(EFFORT_PROMPTS).optional().meta({
			description:
				"When the app asks how many repetitions were left: after the last set of an exercise ('last', the default), after every set or never."
		}),
		effortScale: z.enum(EFFORT_SCALES).optional().meta({
			description: "Shows effort as repetitions left ('left', the default) or as RPE ('rpe')."
		}),
		hiddenMuscles: z
			.array(
				z
					.string()
					.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
					.max(64)
			)
			.max(60)
			.optional()
			.meta({ description: 'Ids of the muscle groups the app leaves out.' }),
		trainingNotes: z.array(z.enum(TRAINING_NOTES)).max(TRAINING_NOTES.length).optional().meta({
			description:
				"The optional hints that are on: eating little for the training ('low_food', on by default), the question how recovered the user feels ('readiness') and the range of motion checks ('range_tests')."
		}),
		maxHeartRate: z.number().int().min(60).max(250).nullable().optional(),
		maxHeartRateSource: z.enum(MAX_HEART_RATE_SOURCES).nullable().optional(),
		// Who resolves queued AI tasks — the MCP assistant, the user's iPhone, or
		// server-side Claude. 'claude' is accepted whether or not it is available.
		aiTaskProcessor: z.enum(aiTaskProcessorKindValues).optional(),
		// Only meaningful when aiTaskProcessor is 'device': log estimates
		// straight away instead of leaving them for review first.
		aiTaskAutoLog: z.boolean().optional(),
		// What the server-side assistant (AI tasks and chat) may do. Chat reads
		// them when a conversation starts; AI tasks on every run.
		aiResearchNutrients: z.boolean().optional(),
		aiWebResearch: z.boolean().optional(),
		aiRealServings: z.boolean().optional(),
		aiTaskCreateFoods: z.boolean().optional(),
		chatAutoApproveAll: z.boolean().optional().meta({
			description:
				'What the assistant chat may do without a confirmation card, all false by default and read for every call: chatAutoApproveAll everything, the other chatAutoApprove fields one kind of action each. A call that needs several kinds runs without a card only when each is on.'
		}),
		chatAutoApproveDiaryDeletes: z.boolean().optional().meta({
			description:
				'Deleting diary records: entries, weight, sleep, fasts, day details and supplement logs. Also needed to delete a food or recipe together with its entries.'
		}),
		chatAutoApproveLibraryDeletes: z.boolean().optional().meta({
			description:
				'Deleting foods, recipes, supplements, reminders and custom meal types, and merging foods.'
		}),
		chatAutoApproveLibraryChanges: z.boolean().optional().meta({
			description:
				'Changes of foods, recipes and supplements that ask today: nutrition of a food in use, ingredients, steps, photos and cleared labels.'
		}),
		chatAutoApproveBulkChanges: z.boolean().optional().meta({
			description: 'Copying a day of entries, and more than 10 changes in one answer.'
		}),
		chatAutoApprovePreferences: z.boolean().optional().meta({
			description:
				'Replacing the favourite time windows, and removing visible nutrients, pinned insights or own reference values.'
		}),
		// IANA timezone reported by the client (e.g. 'Europe/Zurich'). Validated
		// against Intl so a bad value can't break server-side AT TIME ZONE queries.
		timeZone: z
			.string()
			.max(64)
			.refine(
				(tz) => {
					try {
						new Intl.DateTimeFormat('en-US', { timeZone: tz });
						return true;
					} catch (err) {
						Sentry.captureException(err, { level: 'warning' });
						return false;
					}
				},
				{ message: 'Invalid IANA time zone' }
			)
			.optional()
	})
	.strict()
	.meta({ id: 'PreferencesUpdate' });
