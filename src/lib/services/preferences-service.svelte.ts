import { browser } from '$app/env';
import * as Sentry from '@sentry/sveltekit';
import { liveQuery } from 'dexie';
import { db } from '$lib/db';
import { api } from '$lib/api/client';
import { withOfflineFallback } from './base';
import { aiUnlock } from '$lib/utils/ai-unlock';
import { storedProcessorFields } from '$lib/utils/claude-tasks';
import type { DexieUserPreferences } from '$lib/db/types';
import type { paths } from '$lib/api/generated/schema';

type PreferencesPatchBody = NonNullable<
	paths['/api/preferences']['patch']['requestBody']
>['content']['application/json'];

function preferences() {
	return liveQuery(() => db.userPreferences.toCollection().first());
}

async function refresh() {
	if (!browser) return;
	try {
		const { data } = await api.GET('/api/preferences');
		if (data) {
			const p = data.preferences;
			const row: DexieUserPreferences = {
				userId: 'me',
				showChartWidget: p.showChartWidget,
				showFavoritesWidget: p.showFavoritesWidget,
				showSupplementsWidget: p.showSupplementsWidget,
				showWeightWidget: p.showWeightWidget,
				showMealBreakdownWidget: p.showMealBreakdownWidget,
				showTopFoodsWidget: p.showTopFoodsWidget,
				showSleepWidget: p.showSleepWidget,
				showFastingWidget: p.showFastingWidget,
				showDayPropertiesWidget: p.showDayPropertiesWidget,
				showWaterWidget: p.showWaterWidget,
				showActivityWidget: p.showActivityWidget,
				showNotesWidget: p.showNotesWidget,
				showRecipeSuggestionsWidget: p.showRecipeSuggestionsWidget,
				showRatingPromptWidget: p.showRatingPromptWidget,
				widgetOrder: p.widgetOrder,
				mealOrder: p.mealOrder,
				startPage: p.startPage,
				favoriteTapAction: p.favoriteTapAction,
				favoriteMealAssignmentMode: p.favoriteMealAssignmentMode,
				visibleNutrients: p.visibleNutrients,
				pinnedInsights: p.pinnedInsights ?? [],
				updatedAt: p.updatedAt ?? null,
				locale: p.locale,
				timeZone: p.timeZone,
				biologicalSex: p.biologicalSex ?? null,
				waterGoalMl: p.waterGoalMl ?? null,
				activityGoalAdjustment: p.activityGoalAdjustment,
				activityCreditPercent: p.activityCreditPercent,
				todayHeroFigure: p.todayHeroFigure,
				nutrientReferenceSet: p.nutrientReferenceSet,
				customNutrientReferences: p.customNutrientReferences ?? null,
				aiTaskProcessor: p.aiTaskProcessor,
				aiTaskProcessorKind: p.aiTaskProcessorKind ?? p.aiTaskProcessor,
				claude: data.claude ?? { available: false },
				aiTaskAutoLog: p.aiTaskAutoLog,
				aiResearchNutrients: p.aiResearchNutrients,
				aiWebResearch: p.aiWebResearch,
				aiRealServings: p.aiRealServings,
				aiTaskCreateFoods: p.aiTaskCreateFoods,
				trainingEnabled: p.trainingEnabled,
				showTrainingWidget: p.showTrainingWidget,
				effortPrompt: p.effortPrompt,
				effortScale: p.effortScale,
				hiddenMuscles: p.hiddenMuscles,
				trainingNotes: p.trainingNotes,
				maxHeartRate: p.maxHeartRate,
				maxHeartRateSource: p.maxHeartRateSource,
				chatAutoApproveAll: p.chatAutoApproveAll,
				chatAutoApproveDiaryDeletes: p.chatAutoApproveDiaryDeletes,
				chatAutoApproveLibraryDeletes: p.chatAutoApproveLibraryDeletes,
				chatAutoApproveLibraryChanges: p.chatAutoApproveLibraryChanges,
				chatAutoApproveBulkChanges: p.chatAutoApproveBulkChanges,
				chatAutoApprovePreferences: p.chatAutoApprovePreferences,
				favoriteMealTimeframes: (p.favoriteMealTimeframes ?? []).map((t) => ({
					id: t.id,
					userId: 'me',
					mealType: t.mealType,
					customMealTypeId: t.customMealTypeId ?? null,
					startMinute: t.startMinute,
					endMinute: t.endMinute,
					sortOrder: t.sortOrder
				}))
			};
			await db.transaction('rw', db.userPreferences, async () => {
				const cached = await db.userPreferences.get('me');
				const pending = cached?.aiUnlockPending ?? aiUnlock(false, cached?.claude?.chat).pending;
				row.aiUnlockPending = aiUnlock(pending, row.claude?.chat).pending;
				await db.userPreferences.where('userId').notEqual('me').delete();
				await db.userPreferences.put(row);
			});
		}
	} catch (err) {
		// fire-and-forget
		if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { context: 'preferences-service.refresh' } });
		}
	}
}

async function update(prefs: PreferencesPatchBody): Promise<boolean> {
	const existing = await db.userPreferences.toCollection().first();
	if (existing) {
		const processor = prefs.aiTaskProcessor ? storedProcessorFields(prefs.aiTaskProcessor) : {};
		await db.userPreferences.put({
			...existing,
			...prefs,
			...processor
		} as DexieUserPreferences);
	}

	const result = await withOfflineFallback(() => api.PATCH('/api/preferences', { body: prefs }), {
		revert: refresh,
		method: 'PATCH',
		url: '/api/preferences',
		body: prefs as Record<string, unknown>,
		affectedTable: 'userPreferences'
	});
	return result.status !== 'error';
}

// Reports the device's IANA timezone to the server so server-side analytics/MCP
// bucket days/hours in the user's local tz. Only PATCHes when it differs from the
// stored value (loop guard); compares against the authoritative server value.
async function reportTimeZone() {
	if (!browser || !navigator.onLine) return;
	let deviceTz: string;
	try {
		deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch (err) {
		Sentry.captureException(err, { extra: { context: 'preferences-service.reportTimeZone' } });
		return;
	}
	if (!deviceTz) return;
	try {
		const { data } = await api.GET('/api/preferences');
		if (!data) return;
		if (data.preferences.timeZone === deviceTz) return;
		await update({ timeZone: deviceTz });
	} catch (err) {
		// fire-and-forget
		if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { context: 'preferences-service.reportTimeZone' } });
		}
	}
}

/** The note that the assistant was enabled was put away, or the chat opened with access. */
async function settleAiUnlock(): Promise<void> {
	try {
		await db.userPreferences.toCollection().modify({ aiUnlockPending: false });
	} catch (err) {
		Sentry.captureException(err, { extra: { context: 'preferences-service.settleAiUnlock' } });
	}
}

function fetchRemote() {
	return api.GET('/api/preferences');
}

/** What the last answer of the server said about the assistant chat, to read without a connection. */
async function cachedChatCapability() {
	return (await db.userPreferences.get('me'))?.claude?.chat ?? null;
}

export const preferencesService = {
	preferences,
	refresh,
	update,
	reportTimeZone,
	settleAiUnlock,
	fetchRemote,
	cachedChatCapability
};
