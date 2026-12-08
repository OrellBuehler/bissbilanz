import 'zod-openapi';
import * as Sentry from '@sentry/sveltekit';
import { z } from 'zod';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { INSIGHT_CARD_IDS, MAX_PINNED_INSIGHTS } from '$lib/insights/card-ids';
import { aiTaskProcessorKindValues } from '$lib/server/schema';
import { TODAY_HERO_FIGURES } from '$lib/utils/today-hero';

const timeStringSchema = z.string().regex(/^\d{2}:\d{2}$/);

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
