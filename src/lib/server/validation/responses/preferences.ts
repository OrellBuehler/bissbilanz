import 'zod-openapi';
import { z } from 'zod';
import { chatCapabilitySchema } from './chat';
import { aiTaskProcessorKindValues, aiTaskProcessorValues } from '$lib/server/schema';
import { TODAY_HERO_FIGURES } from '$lib/utils/today-hero';
import { NUTRIENT_REFERENCE_SETS } from '$lib/analytics/nutrient-reference-sets';
import {
	EFFORT_PROMPTS,
	EFFORT_SCALES,
	MAX_HEART_RATE_SOURCES,
	TRAINING_NOTES
} from '$lib/training/preferences';

const favoriteMealTimeframeSchema = z
	.object({
		id: z.string().uuid(),
		mealType: z.string(),
		customMealTypeId: z.string().uuid().nullable().optional(),
		startMinute: z.number().int(),
		endMinute: z.number().int(),
		startTime: z.string(),
		endTime: z.string(),
		sortOrder: z.number().int()
	})
	.meta({ id: 'FavoriteMealTimeframe' });

const preferencesSchema = z
	.object({
		showChartWidget: z.boolean(),
		showFavoritesWidget: z.boolean(),
		showSupplementsWidget: z.boolean(),
		showWeightWidget: z.boolean(),
		showMealBreakdownWidget: z.boolean(),
		showTopFoodsWidget: z.boolean(),
		showSleepWidget: z.boolean(),
		showFastingWidget: z.boolean(),
		showDayPropertiesWidget: z.boolean(),
		showWaterWidget: z.boolean(),
		showActivityWidget: z.boolean(),
		showNotesWidget: z.boolean(),
		showRecipeSuggestionsWidget: z.boolean(),
		showRatingPromptWidget: z.boolean().optional().meta({
			description:
				"Whether Today may ask 'How was it?' about yesterday's biggest unrated food or recipe. The card sits below the headline and has no key in widgetOrder. The server always sends it; treat absent as true."
		}),
		widgetOrder: z.array(z.string()),
		mealOrder: z.array(z.string()),
		startPage: z.string(),
		favoriteTapAction: z.string(),
		favoriteMealAssignmentMode: z.string(),
		visibleNutrients: z.array(z.string()),
		pinnedInsights: z.array(z.string()).optional(),
		caloricLagDaysOverride: z.number().int().min(1).max(7).nullable().optional(),
		waterGoalMl: z.number().int(),
		biologicalSex: z.enum(['male', 'female']).nullable().optional(),
		activityGoalAdjustment: z.boolean(),
		activityCreditPercent: z.number().int(),
		todayHeroFigure: z
			.string()
			.meta({
				description:
					"The big number on Today: calories left ('remaining'), calories eaten so far ('eaten') or the day's activity-adjusted calorie goal ('budget'). The server always sends it; treat an absent or unknown value as 'remaining'.",
				'x-extensible-enum': [...TODAY_HERO_FIGURES]
			})
			.optional(),
		nutrientReferenceSet: z
			.string()
			.meta({
				description:
					"The micronutrient reference values: 'us' (US Dietary Reference Intakes), 'ch' (Swiss FSVO values, US where none) or 'custom' (customNutrientReferences, US where none). The server always sends it; treat an absent or unknown value as 'us'.",
				'x-extensible-enum': [...NUTRIENT_REFERENCE_SETS]
			})
			.optional(),
		customNutrientReferences: z.record(z.string(), z.number()).nullable().optional().meta({
			description:
				"The user's own reference values (nutrient key to an amount in the nutrient's unit), used while nutrientReferenceSet is 'custom' (niacin, vitaminB3, in mg of niacin equivalents). Kept while another set is chosen. Ignore keys you do not know."
		}),
		trainingEnabled: z.boolean().optional().meta({
			description:
				'Shows the workout module. The server always sends it; a server without it has no /api/training routes, so offer the module only when it is there.'
		}),
		showTrainingWidget: z.boolean().optional().meta({
			description:
				"Shows the workout card on Today while trainingEnabled is on. widgetOrder has the key 'training' only once the user arranged the cards with it; without it the card follows 'activity'."
		}),
		effortPrompt: z
			.string()
			.meta({
				description: "Treat an absent or unknown value as 'last'.",
				'x-extensible-enum': [...EFFORT_PROMPTS]
			})
			.optional(),
		effortScale: z
			.string()
			.meta({
				description: "Treat an absent or unknown value as 'left'.",
				'x-extensible-enum': [...EFFORT_SCALES]
			})
			.optional(),
		hiddenMuscles: z.array(z.string()).optional(),
		trainingNotes: z
			.array(z.string().meta({ 'x-extensible-enum': [...TRAINING_NOTES] }))
			.optional(),
		maxHeartRate: z.number().int().nullable().optional(),
		maxHeartRateSource: z
			.string()
			.meta({ 'x-extensible-enum': [...MAX_HEART_RATE_SOURCES] })
			.nullable()
			.optional(),
		// Never 'claude': a stored claude choice reads as 'assistant' here so
		// shipped clients keep decoding. Read aiTaskProcessorKind for the real value.
		aiTaskProcessor: z.enum(aiTaskProcessorValues),
		aiTaskProcessorKind: z
			.string()
			.meta({
				description:
					"The stored processor, including values newer than the legacy aiTaskProcessor enum (e.g. 'claude'). Unknown values should be treated like aiTaskProcessor.",
				'x-extensible-enum': [...aiTaskProcessorKindValues]
			})
			.optional(),
		aiTaskAutoLog: z.boolean(),
		aiResearchNutrients: z.boolean().optional(),
		aiWebResearch: z.boolean().optional(),
		aiRealServings: z.boolean().optional(),
		aiTaskCreateFoods: z.boolean().optional(),
		chatAutoApproveAll: z.boolean().optional().meta({
			description:
				'Whether the assistant chat runs everything without a confirmation card. The server always sends the chatAutoApprove fields; absent means an older server that always asks and cannot store them.'
		}),
		chatAutoApproveDiaryDeletes: z.boolean().optional(),
		chatAutoApproveLibraryDeletes: z.boolean().optional(),
		chatAutoApproveLibraryChanges: z.boolean().optional(),
		chatAutoApproveBulkChanges: z.boolean().optional(),
		chatAutoApprovePreferences: z.boolean().optional(),
		locale: z.string().nullable(),
		timeZone: z.string(),
		updatedAt: z.string().optional(),
		favoriteMealTimeframes: z.array(favoriteMealTimeframeSchema),
		userId: z.string().uuid().optional().meta({
			description: 'The signed-in user. Absent until preferences were first saved.'
		}),
		correlationWindowDays: z.number().int().optional().meta({
			description:
				'Not settable through the API and not used by the apps. Absent until preferences were first saved.'
		})
	})
	.meta({ id: 'Preferences' });

const claudeCapabilitySchema = z
	.object({
		available: z.boolean(),
		remainingBudgetUsd: z.number().optional(),
		chat: chatCapabilitySchema.optional().meta({
			description:
				'Whether the assistant chat (/api/chat) can take a message now. Sent on GET; a chat call needs more budget headroom than an AI task, so it can be unavailable while available is true.'
		})
	})
	.meta({
		id: 'ClaudeCapability',
		description:
			'Whether server-side Claude processing can run for this user right now. remainingBudgetUsd (USD, 2 decimals) is only present when available.'
	});

export const preferencesResponseSchema = z
	.object({
		preferences: preferencesSchema,
		claude: claudeCapabilitySchema.optional()
	})
	.meta({ id: 'PreferencesResponse' });
