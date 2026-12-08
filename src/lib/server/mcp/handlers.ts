import {
	createFood,
	updateFood,
	deleteFood,
	listFoods,
	listRecentFoods,
	getFood,
	findFoodByBarcode,
	listFoodBrands
} from '$lib/server/foods';
import { mergeFoods } from '$lib/server/food-merge';
import { findDuplicateGroups } from '$lib/server/food-duplicates';
import {
	createRecipe,
	updateRecipe,
	deleteRecipe,
	listRecipes,
	getRecipe,
	listRecipeIngredientNames,
	expandIncludedRecipes
} from '$lib/server/recipes';
import {
	createEntry,
	listEntriesByDate,
	listEntriesByDateRange,
	updateEntry,
	deleteEntry,
	copyEntries
} from '$lib/server/entries';
import { getGoals, upsertGoals } from '$lib/server/goals';
import { listFavoriteFoods, listFavoriteRecipes } from '$lib/server/favorites';
import {
	createWeightEntry,
	updateWeightEntry,
	deleteWeightEntry,
	getLatestWeight,
	getWeightWithTrend,
	getWeightEntriesByDateRange
} from '$lib/server/weight';
import {
	getWeeklyStats,
	getMonthlyStats,
	getDailyBreakdown,
	getMealBreakdown,
	getTopFoods,
	getStreaks,
	computeAverages
} from '$lib/server/stats';
import { formatDailyStatus } from '$lib/server/mcp/format';
import { todayInTimeZone } from '$lib/utils/dates';
import {
	getUserTimeZone,
	getPreferences,
	getUserLocale,
	updatePreferences,
	DEFAULT_PREFERENCES
} from '$lib/server/preferences';
import { getClaudeCapabilitySafe } from '$lib/server/claude/capability';
import {
	createSupplement,
	listSupplements,
	updateSupplement,
	deleteSupplement,
	unlogSupplement,
	getLogsForDate,
	getLogsForRange,
	logSupplement,
	getSupplementById,
	getSupplementChecklist
} from '$lib/server/supplements';
import { fetchProduct, searchProductsResult } from '$lib/server/openfoodfacts';
import { discardImportedImages, importImageFromUrl } from '$lib/server/image-download';
import {
	createSleepEntry,
	getSleepEntriesByDateRange,
	getLatestSleep,
	updateSleepEntry,
	deleteSleepEntry
} from '$lib/server/sleep';
import {
	getFoodDiversityData,
	getMealTimingData,
	getSleepFoodCorrelationData,
	getWeightFoodSeries,
	getExtendedNutrientEntries,
	getDailyNutrientTotals
} from '$lib/server/analytics';
import {
	getRdaNutrientEntries,
	getNutrientCandidates,
	getNutrientReferenceSettings
} from '$lib/server/nutrient-insights';
import { listLabelStats, setFoodLabels, setFoodLabelsBatch } from '$lib/server/food-labels';
import { setRecipeLabels, setRecipeLabelsBatch } from '$lib/server/recipe-labels';
import {
	listMealTypes,
	createMealType,
	updateMealType,
	renameMealType,
	deleteMealType
} from '$lib/server/meal-types';
import {
	listFastingSessions,
	getFastingSession,
	findOverlappingFast,
	upsertFastingSession,
	updateFastingSession,
	deleteFastingSession
} from '$lib/server/fasting';
import {
	listReminders,
	getReminderById,
	createReminder,
	updateReminder,
	deleteReminder
} from '$lib/server/reminders';
import { getFoodUsage, getRecipeUsage } from '$lib/server/usage';
import { searchFdcFoods } from '$lib/server/fooddata-central';
import { swissFoodService } from '$lib/server/swiss-foods';
import {
	getDayProperties,
	getDayPropertiesRange,
	setDayProperties,
	deleteDayProperties,
	getFastingDays
} from '$lib/server/day-properties';
import { getCalendarStats } from '$lib/server/stats';
import { listAiTasks, getAiTask, updateAiTask, dismissAiTaskByAgent } from '$lib/server/ai-tasks';
import { createHandlers } from './create-handlers';

export { createHandlers, type HandlerDeps } from './create-handlers';

export const {
	handleGetDailyStatus,
	handleSearchFoods,
	handleCreateFood,
	handleCreateRecipe,
	handleLogFood,
	handleGetSupplementStatus,
	handleLogSupplement,
	handleListEntries,
	handleUpdateEntry,
	handleDeleteEntry,
	handleGetGoals,
	handleUpdateGoals,
	handleListRecipes,
	handleGetRecipe,
	handleGetFood,
	handleListFavorites,
	handleLogWeight,
	handleGetWeight,
	handleGetWeeklyStats,
	handleGetMonthlyStats,
	handleCopyEntries,
	handleFindFoodByBarcode,
	handleUpdateFood,
	handleDeleteFood,
	handleListRecentFoods,
	handleMergeFoods,
	handleFindDuplicateFoods,
	handleUpdateRecipe,
	handleDeleteRecipe,
	handleCreateSupplement,
	handleListSupplements,
	handleUpdateSupplement,
	handleDeleteSupplement,
	handleUnlogSupplement,
	handleUpdateWeight,
	handleDeleteWeight,
	handleGetDailyBreakdown,
	handleGetMealBreakdown,
	handleGetTopFoods,
	handleGetStreaks,
	handleGetMaintenanceCalories,
	handleSearchOpenFoodFacts,
	handleLogSleep,
	handleGetSleep,
	handleUpdateSleep,
	handleDeleteSleep,
	handleGetFoodDiversity,
	handleGetMealTiming,
	handleGetSleepFoodCorrelation,
	handleGetWeightFoodSeries,
	handleGetExtendedNutrients,
	handleGetDailyNutrients,
	handleGetNutrientGaps,
	handleFindNutrientSources,
	handleGetEatingPatterns,
	handleGetMealPlanContext,
	handleListMealTypes,
	handleGetSupplementHistory,
	handleGetDayProperties,
	handleSetDayProperties,
	handleDeleteDayProperties,
	handleGetCalendarStats,
	handleListUnlabeledFoods,
	handleListLabels,
	handleSetFoodLabels,
	handleSetFoodLabelsBatch,
	handleListUnlabeledRecipes,
	handleSetRecipeLabels,
	handleSetRecipeLabelsBatch,
	handleListAiTasks,
	handleGetAiTask,
	handleCompleteAiTask,
	handleDismissAiTask,
	handleListFasts,
	handleLogFast,
	handleUpdateFast,
	handleDeleteFast,
	handleListReminders,
	handleCreateReminder,
	handleUpdateReminder,
	handleDeleteReminder,
	handleGetPreferences,
	handleUpdatePreferences,
	handleCreateMealType,
	handleUpdateMealType,
	handleDeleteMealType,
	handleGetFoodUsage,
	handleGetRecipeUsage,
	handleListFoodBrands,
	handleSearchNutrientDatabase,
	handleSearchSwissFoodDatabase
} = createHandlers({
	listFoods,
	createFood,
	updateFood,
	deleteFood,
	getFood,
	findFoodByBarcode,
	listRecentFoods,
	mergeFoods,
	findDuplicateGroups,
	setFoodLabels,
	listLabelStats,
	setFoodLabelsBatch,
	setRecipeLabels,
	setRecipeLabelsBatch,
	listRecipeIngredientNames,
	createRecipe,
	updateRecipe,
	deleteRecipe,
	listRecipes,
	getRecipe,
	expandIncludedRecipes,
	createEntry,
	listEntriesByDate,
	updateEntry,
	deleteEntry,
	copyEntries,
	getGoals,
	upsertGoals,
	listFavoriteFoods,
	listFavoriteRecipes,
	createWeightEntry,
	updateWeightEntry,
	deleteWeightEntry,
	getLatestWeight,
	getWeightWithTrend,
	getWeeklyStats,
	getMonthlyStats,
	getDailyBreakdown,
	getMealBreakdown,
	getTopFoods,
	getStreaks,
	formatDailyStatus,
	todayForUser: async (userId: string) => todayInTimeZone(await getUserTimeZone(userId)),
	createSupplement,
	listSupplements,
	updateSupplement,
	deleteSupplement,
	unlogSupplement,
	getLogsForDate,
	logSupplement,
	getSupplementById,
	getSupplementChecklist,
	fetchProduct,
	importImageFromUrl,
	discardImportedImages,
	searchProductsResult,
	createSleepEntry,
	getSleepEntriesByDateRange,
	getLatestSleep,
	updateSleepEntry,
	deleteSleepEntry,
	getLogsForRange,
	computeAverages,
	listEntriesByDateRange,
	getWeightEntriesByDateRange,
	getFastingDays,
	getFoodDiversityData,
	getMealTimingData,
	getSleepFoodCorrelationData,
	getWeightFoodSeries,
	getExtendedNutrientEntries,
	getDailyNutrientTotals,
	getRdaNutrientEntries,
	getNutrientCandidates,
	getNutrientReferenceSettings,
	getUserTimeZone,
	getPreferences,
	getUserLocale,
	updatePreferences,
	defaultPreferences: DEFAULT_PREFERENCES,
	getClaudeCapabilitySafe,
	listMealTypes,
	createMealType,
	updateMealType,
	renameMealType,
	deleteMealType,
	listFastingSessions,
	getFastingSession,
	findOverlappingFast,
	upsertFastingSession,
	updateFastingSession,
	deleteFastingSession,
	listReminders,
	getReminderById,
	createReminder,
	updateReminder,
	deleteReminder,
	getFoodUsage,
	getRecipeUsage,
	listFoodBrands,
	searchFdcFoods,
	searchSwissFoods: swissFoodService.search,
	getDayProperties,
	getDayPropertiesRange,
	setDayProperties,
	deleteDayProperties,
	getCalendarStats,
	listAiTasks,
	getAiTask,
	updateAiTask,
	dismissAiTaskByAgent
});
