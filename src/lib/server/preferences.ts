import { getDB } from '$lib/server/db';
import { ApiError } from '$lib/server/errors';
import {
	DEFAULT_MEAL_TYPES,
	parseTimeToMinutes,
	validateFavoriteMealTimeframes
} from '$lib/utils/meals';
import {
	customMealTypes,
	favoriteMealTimeframes,
	userPreferences,
	users
} from '$lib/server/schema';
import { preferencesUpdateSchema } from '$lib/server/validation';
import { DEFAULT_VISIBLE_NUTRIENTS } from '$lib/nutrients';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Result } from '$lib/server/types';
import { normalizeSectionOrder } from '$lib/utils/widget-order';
import { lwwClamp, lwwStamp } from '$lib/server/sync/conflict';
import { legacyAiTaskProcessor } from '$lib/server/ai-task-kinds';
import { DEFAULT_TODAY_HERO_FIGURE } from '$lib/utils/today-hero';
import { DEFAULT_NUTRIENT_REFERENCE_SET } from '$lib/analytics/nutrient-reference-sets';
import {
	DEFAULT_EFFORT_PROMPT,
	DEFAULT_EFFORT_SCALE,
	DEFAULT_HIDDEN_MUSCLES,
	DEFAULT_TRAINING_NOTES
} from '$lib/training/preferences';

type FavoriteMealTimeframePreference = {
	id: string;
	mealType: string;
	customMealTypeId: string | null;
	startMinute: number;
	endMinute: number;
	startTime: string;
	endTime: string;
	sortOrder: number;
};

type PreferencesResponse = typeof userPreferences.$inferSelect & {
	aiTaskProcessorKind: string;
	locale: string | null;
	favoriteMealTimeframes: FavoriteMealTimeframePreference[];
};

export const DEFAULT_PREFERENCES = {
	showChartWidget: true,
	showFavoritesWidget: true,
	showSupplementsWidget: true,
	showWeightWidget: true,
	showMealBreakdownWidget: true,
	showTopFoodsWidget: true,
	showSleepWidget: true,
	showFastingWidget: true,
	showDayPropertiesWidget: true,
	showWaterWidget: true,
	showActivityWidget: true,
	showNotesWidget: true,
	showRecipeSuggestionsWidget: true,
	widgetOrder: [
		'fasting',
		'water',
		'activity',
		'notes',
		'day-properties',
		'chart',
		'favorites',
		'recipe-suggestions',
		'supplements',
		'weight',
		'meal-breakdown',
		'top-foods',
		'sleep',
		'summary',
		'daylog'
	] as string[],
	mealOrder: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] as string[],
	pinnedInsights: [] as string[],
	startPage: 'dashboard' as const,
	locale: 'en' as const,
	timeZone: 'UTC' as const,
	favoriteTapAction: 'instant' as const,
	favoriteMealAssignmentMode: 'time_based' as const,
	visibleNutrients: [...DEFAULT_VISIBLE_NUTRIENTS] as string[],
	biologicalSex: null as 'male' | 'female' | null,
	waterGoalMl: 2000,
	activityGoalAdjustment: false,
	activityCreditPercent: 50,
	todayHeroFigure: DEFAULT_TODAY_HERO_FIGURE,
	nutrientReferenceSet: DEFAULT_NUTRIENT_REFERENCE_SET,
	customNutrientReferences: null as Record<string, number> | null,
	trainingEnabled: false,
	effortPrompt: DEFAULT_EFFORT_PROMPT as string,
	effortScale: DEFAULT_EFFORT_SCALE as string,
	hiddenMuscles: [...DEFAULT_HIDDEN_MUSCLES] as string[],
	trainingNotes: [...DEFAULT_TRAINING_NOTES] as string[],
	maxHeartRate: null as number | null,
	maxHeartRateSource: null as string | null,
	aiTaskProcessor: 'assistant' as const,
	aiTaskProcessorKind: 'assistant' as const,
	aiTaskAutoLog: false,
	aiResearchNutrients: true,
	aiWebResearch: true,
	aiRealServings: true,
	aiTaskCreateFoods: true,
	chatAutoApproveAll: false,
	chatAutoApproveDiaryDeletes: false,
	chatAutoApproveLibraryDeletes: false,
	chatAutoApproveLibraryChanges: false,
	chatAutoApproveBulkChanges: false,
	chatAutoApprovePreferences: false,
	favoriteMealTimeframes: [] as FavoriteMealTimeframePreference[]
};

const DAY_DETAIL_VISIBILITY_KEYS = [
	'showWaterWidget',
	'showActivityWidget',
	'showNotesWidget'
] as const;

const normalizeMealOrder = (order: string[], customMealNames: string[]): string[] => {
	const allMeals = [...(DEFAULT_MEAL_TYPES as readonly string[]), ...customMealNames];
	const validSet = new Set(allMeals);
	const result = [...new Set(order)].filter((m) => validSet.has(m));
	for (const meal of allMeals) {
		if (!result.includes(meal)) {
			result.push(meal);
		}
	}
	return result;
};

const formatMinutesToTime = (minute: number) => {
	const hours = Math.floor(minute / 60)
		.toString()
		.padStart(2, '0');
	const minutes = (minute % 60).toString().padStart(2, '0');
	return `${hours}:${minutes}`;
};

const serializeFavoriteMealTimeframe = (
	row: typeof favoriteMealTimeframes.$inferSelect
): FavoriteMealTimeframePreference => ({
	id: row.id,
	mealType: row.mealType,
	customMealTypeId: row.customMealTypeId,
	startMinute: row.startMinute,
	endMinute: row.endMinute,
	startTime: formatMinutesToTime(row.startMinute),
	endTime: formatMinutesToTime(row.endMinute),
	sortOrder: row.sortOrder
});

const mapPreferencesPersistenceError = (error: unknown): Error => {
	const dbError = error as { code?: string; constraint?: string; message?: string };

	if (
		dbError.code === '23P01' ||
		dbError.constraint === 'favorite_meal_timeframes_no_overlap_per_user'
	) {
		return new ApiError(409, 'Favorite meal timeframes overlap');
	}

	if (dbError.code === '23503') {
		return new ApiError(
			409,
			'Favorite meal timeframe references a missing or protected custom meal type'
		);
	}

	if (dbError.code === '23514') {
		return new ApiError(400, 'Invalid favorite meal timeframe range');
	}

	return error as Error;
};

const buildNormalizedTimeframeRows = async (
	db: ReturnType<typeof getDB>,
	userId: string,
	inputs:
		| Array<{
				mealType: string;
				customMealTypeId?: string | null;
				startTime: string;
				endTime: string;
		  }>
		| undefined
) => {
	if (inputs === undefined) return undefined;

	const validation = validateFavoriteMealTimeframes(
		inputs.map((input) => ({
			mealType: input.mealType,
			startTime: input.startTime,
			endTime: input.endTime
		}))
	);

	if (!validation.valid) {
		const messageByError: Record<typeof validation.error, string> = {
			'invalid-time': 'Invalid favorite meal timeframe time format',
			'invalid-range': 'Invalid favorite meal timeframe range',
			overlap: 'Favorite meal timeframes overlap',
			'missing-meal-type': 'Meal type is required for favorite meal timeframe'
		};
		throw new ApiError(400, messageByError[validation.error]);
	}

	const customIds = [
		...new Set(inputs.map((input) => input.customMealTypeId).filter(Boolean))
	] as string[];
	const customMealsById = new Map<string, { id: string; name: string }>();

	if (customIds.length > 0) {
		const rows = await db
			.select({ id: customMealTypes.id, name: customMealTypes.name })
			.from(customMealTypes)
			.where(and(eq(customMealTypes.userId, userId), inArray(customMealTypes.id, customIds)));

		for (const row of rows) customMealsById.set(row.id, row);

		if (customMealsById.size !== customIds.length) {
			throw new ApiError(400, 'One or more custom meal types are invalid');
		}
	}

	const prepared = inputs.map((input) => {
		const startMinute = parseTimeToMinutes(input.startTime);
		const endMinute = parseTimeToMinutes(input.endTime);
		if (startMinute === null || endMinute === null) {
			throw new ApiError(400, 'Invalid favorite meal timeframe time format');
		}

		const customMeal = input.customMealTypeId ? customMealsById.get(input.customMealTypeId) : null;
		return {
			mealType: customMeal?.name ?? input.mealType.trim(),
			customMealTypeId: customMeal?.id ?? null,
			startMinute,
			endMinute
		};
	});

	prepared.sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);

	return prepared.map((row, index) => ({
		userId,
		mealType: row.mealType,
		customMealTypeId: row.customMealTypeId,
		startMinute: row.startMinute,
		endMinute: row.endMinute,
		sortOrder: index,
		updatedAt: new Date()
	}));
};

/**
 * The user's stored IANA timezone (default 'UTC'). Used by server-side date
 * bucketing so "today" and day boundaries follow the user's local day.
 */
export const getUserTimeZone = async (userId: string): Promise<string> => {
	const db = getDB();
	const [row] = await db
		.select({ timeZone: userPreferences.timeZone })
		.from(userPreferences)
		.where(eq(userPreferences.userId, userId));
	return row?.timeZone ?? 'UTC';
};

/** The account's language (users.locale), 'en' when unset. */
export const getUserLocale = async (userId: string): Promise<string> => {
	const db = getDB();
	const [row] = await db.select({ locale: users.locale }).from(users).where(eq(users.id, userId));
	return row?.locale ?? 'en';
};

export const getPreferences = async (userId: string) => {
	const db = getDB();
	const [prefsResult, timeframeRows, userResult, customMeals] = await Promise.all([
		db.select().from(userPreferences).where(eq(userPreferences.userId, userId)),
		db
			.select()
			.from(favoriteMealTimeframes)
			.where(eq(favoriteMealTimeframes.userId, userId))
			.orderBy(asc(favoriteMealTimeframes.startMinute), asc(favoriteMealTimeframes.sortOrder)),
		db.select({ locale: users.locale }).from(users).where(eq(users.id, userId)),
		db
			.select({ name: customMealTypes.name })
			.from(customMealTypes)
			.where(eq(customMealTypes.userId, userId))
			.orderBy(asc(customMealTypes.sortOrder))
	]);

	const [prefs] = prefsResult;
	if (!prefs) return null;

	const [user] = userResult;
	const customMealNames = customMeals.map((m) => m.name);

	return {
		...prefs,
		aiTaskProcessor: legacyAiTaskProcessor(prefs.aiTaskProcessor),
		aiTaskProcessorKind: prefs.aiTaskProcessor,
		widgetOrder: normalizeSectionOrder(prefs.widgetOrder),
		mealOrder: normalizeMealOrder(prefs.mealOrder ?? [], customMealNames),
		// Clients key their lists by these values; a stored duplicate would crash them.
		visibleNutrients: [...new Set(prefs.visibleNutrients)],
		pinnedInsights: [...new Set(prefs.pinnedInsights)],
		hiddenMuscles: [...new Set(prefs.hiddenMuscles)],
		trainingNotes: [...new Set(prefs.trainingNotes)],
		locale: user?.locale ?? 'en',
		favoriteMealTimeframes: timeframeRows.map(serializeFavoriteMealTimeframe)
	};
};

// Keeps the legacy combined toggle and the three split ones consistent: an
// older client hiding 'day-properties' hides all three cards, and the legacy
// flag reads as on while any of the three is still shown.
const syncDayDetailVisibility = async (
	db: ReturnType<typeof getDB>,
	userId: string,
	prefsData: Partial<Record<(typeof DAY_DETAIL_VISIBILITY_KEYS)[number], boolean>> & {
		showDayPropertiesWidget?: boolean;
	}
) => {
	const splitGiven = DAY_DETAIL_VISIBILITY_KEYS.some((key) => prefsData[key] !== undefined);
	if (!splitGiven) {
		if (prefsData.showDayPropertiesWidget !== undefined) {
			for (const key of DAY_DETAIL_VISIBILITY_KEYS) {
				prefsData[key] = prefsData.showDayPropertiesWidget;
			}
		}
		return;
	}
	const [existing] = await db
		.select({
			showWaterWidget: userPreferences.showWaterWidget,
			showActivityWidget: userPreferences.showActivityWidget,
			showNotesWidget: userPreferences.showNotesWidget
		})
		.from(userPreferences)
		.where(eq(userPreferences.userId, userId));
	prefsData.showDayPropertiesWidget = DAY_DETAIL_VISIBILITY_KEYS.some(
		(key) => prefsData[key] ?? existing?.[key] ?? DEFAULT_PREFERENCES[key]
	);
};

export const updatePreferences = async (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<PreferencesResponse | undefined>> => {
	const result = preferencesUpdateSchema.safeParse(payload);
	if (!result.success) {
		return { success: false, error: result.error };
	}

	try {
		const db = getDB();

		// LWW guard. Preferences span several tables, so rather than a per-statement
		// SQL guard we gate the whole update on the prefs row's version: if a newer
		// edit already landed, this stale offline write is rejected (handler 409s).
		const clampedEditedAt = lwwClamp(clientEditedAt);
		if (clampedEditedAt) {
			const [existing] = await db
				.select({ updatedAt: userPreferences.updatedAt })
				.from(userPreferences)
				.where(eq(userPreferences.userId, userId));
			if (existing?.updatedAt && existing.updatedAt > clampedEditedAt) {
				return { success: true, data: undefined };
			}
		}
		const stamp = lwwStamp(clientEditedAt);

		const {
			locale,
			favoriteMealTimeframes: favoriteMealTimeframesInput,
			waterGoalMl: waterGoalMlInput,
			...rest
		} = result.data;
		// The column is NOT NULL; null means "back to the default".
		const prefsData = {
			...rest,
			...(waterGoalMlInput !== undefined
				? { waterGoalMl: waterGoalMlInput ?? DEFAULT_PREFERENCES.waterGoalMl }
				: {})
		};
		await syncDayDetailVisibility(db, userId, prefsData);
		const normalizedTimeframes = await buildNormalizedTimeframeRows(
			db,
			userId,
			favoriteMealTimeframesInput
		);

		await db.transaction(async (tx) => {
			if (locale !== undefined) {
				await tx.update(users).set({ locale, updatedAt: new Date() }).where(eq(users.id, userId));
			}

			if (normalizedTimeframes !== undefined) {
				await tx.delete(favoriteMealTimeframes).where(eq(favoriteMealTimeframes.userId, userId));

				if (normalizedTimeframes.length > 0) {
					await tx.insert(favoriteMealTimeframes).values(normalizedTimeframes);
				}
			}

			const hasPrefsData = Object.keys(prefsData).length > 0;
			if (hasPrefsData) {
				await tx
					.insert(userPreferences)
					.values({ userId, ...prefsData, updatedAt: stamp })
					.onConflictDoUpdate({
						target: userPreferences.userId,
						set: { ...prefsData, updatedAt: stamp }
					});
			} else {
				const [existing] = await tx
					.select()
					.from(userPreferences)
					.where(eq(userPreferences.userId, userId));

				if (!existing) {
					await tx.insert(userPreferences).values({ userId, updatedAt: stamp });
				}
			}
		});

		const fullPreferences = await getPreferences(userId);
		if (!fullPreferences) {
			return { success: false, error: new Error('Failed to load updated preferences') };
		}

		return { success: true, data: fullPreferences };
	} catch (error) {
		return { success: false, error: mapPreferencesPersistenceError(error) };
	}
};
