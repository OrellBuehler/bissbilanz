/**
 * Dexie (IndexedDB) types for offline cache.
 * These mirror the server API response shapes — not the raw DB schema —
 * so cached data can be served directly without transformation.
 */
import type { components } from '$lib/api/generated/schema';
import type { StoredPhoto, UploadedPhotos } from '$lib/outbox/photos';
import type { OutboxItem } from '$lib/outbox/types';

// ── Foods ──────────────────────────────────────────────────────────
export type DexieFood = {
	id: string;
	userId: string;
	name: string;
	brand: string | null;
	kind: 'food' | 'supplement';
	servingSize: number;
	servingUnit: string;
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
	fiber: number;
	// Fat breakdown
	saturatedFat: number | null;
	monounsaturatedFat: number | null;
	polyunsaturatedFat: number | null;
	transFat: number | null;
	cholesterol: number | null;
	omega3: number | null;
	omega6: number | null;
	// Sugar & carb details
	sugar: number | null;
	addedSugars: number | null;
	sugarAlcohols: number | null;
	starch: number | null;
	// Minerals
	sodium: number | null;
	potassium: number | null;
	calcium: number | null;
	iron: number | null;
	magnesium: number | null;
	phosphorus: number | null;
	zinc: number | null;
	copper: number | null;
	manganese: number | null;
	selenium: number | null;
	iodine: number | null;
	fluoride: number | null;
	chromium: number | null;
	molybdenum: number | null;
	chloride: number | null;
	// Vitamins
	vitaminA: number | null;
	vitaminC: number | null;
	vitaminD: number | null;
	vitaminE: number | null;
	vitaminK: number | null;
	vitaminB1: number | null;
	vitaminB2: number | null;
	vitaminB3: number | null;
	vitaminB5: number | null;
	vitaminB6: number | null;
	vitaminB7: number | null;
	vitaminB9: number | null;
	vitaminB12: number | null;
	// Other
	caffeine: number | null;
	alcohol: number | null;
	water: number | null;
	salt: number | null;
	barcode: string | null;
	isFavorite: boolean;
	// Stars 1 to 5; null or absent (rows cached before ratings) while unrated.
	rating?: number | null;
	ratingNote?: string | null;
	nutriScore: string | null;
	novaGroup: number | null;
	additives: string[] | null;
	ingredientsText: string | null;
	imageUrl: string | null;
	// General en_US nouns for what the food physically is ("banana", "bottle").
	// Server-aggregated; no index needed, so no Dexie version bump.
	labels?: string[] | null;
	// Set by the server on every write; the delta-sync cursor. Never edited locally.
	serverModifiedAt?: string;
	// 1 while isFavorite, absent otherwise. Maintained by the foods hooks in
	// db/index.ts so favourites are an indexed lookup (booleans cannot be keys).
	favKey?: 1;
	createdAt: string | null;
	updatedAt: string | null;
};

// ── Meal Plan & Shopping List ──────────────────────────────────────
export type DexiePlannedMeal = components['schemas']['PlannedMeal'];
export type DexieShoppingItem = Omit<components['schemas']['ShoppingItem'], 'unit'> & {
	unit: 'g' | 'ml' | null;
};
export type DexieShoppingPref = components['schemas']['ShoppingPref'];

// ── Food Entries (denormalized from server JOINs) ──────────────────
export type DexieFoodEntry = {
	id: string;
	foodId: string | null;
	recipeId: string | null;
	date: string;
	mealType: string;
	servings: number;
	notes: string | null;
	// Denormalized fields from server JOIN
	foodName: string | null;
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
	servingSize: number | null;
	servingUnit: string | null;
	quickNutrients?: Record<string, number> | null;
	// The planned meal this entry logs.
	plannedMealId?: string | null;
	// Thumbnail of the referenced food or recipe; not indexed, so no Dexie
	// version bump.
	imageUrl?: string | null;
	createdAt: string | null;
};

// ── Recipes ────────────────────────────────────────────────────────
export type DexieRecipe = {
	id: string;
	userId: string;
	name: string;
	totalServings: number;
	isFavorite: boolean;
	rating?: number | null;
	ratingNote?: string | null;
	imageUrl: string | null;
	// Grams of the finished dish (optional) — lets an entry be logged by
	// weight instead of by serving count.
	cookedWeight: number | null;
	// Computed macros (from server aggregation)
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
	// Number of cooking steps; the list endpoint only sends the count, the
	// steps themselves live in `recipeSteps`. Absent on rows cached by older builds.
	stepCount?: number;
	// English labels, same vocabulary as foods; absent on rows cached by older builds.
	labels?: string[] | null;
	createdAt: string | null;
	updatedAt: string | null;
};

export type DexieRecipeStep = {
	id: string;
	recipeId: string;
	sortOrder: number;
	text: string;
	imageUrl: string | null;
};

export type DexieRecipeIngredient = {
	id: string;
	recipeId: string;
	foodId: string;
	quantity: number;
	servingUnit: string;
	sortOrder: number;
	/** The recipe's `updatedAt` when these were fetched; an older copy is stale. */
	recipeUpdatedAt?: string | null;
};

// ── Goals ──────────────────────────────────────────────────────────
export type DexieUserGoals = {
	userId: string;
	calorieGoal: number;
	proteinGoal: number;
	carbGoal: number;
	fatGoal: number;
	fiberGoal: number;
	sodiumGoal: number | null;
	sugarGoal: number | null;
	targetWeightKg: number | null;
	targetDate: string | null;
	updatedAt: string | null;
};

// ── Preferences ────────────────────────────────────────────────────
export type DexieFavoriteMealTimeframe = {
	id: string;
	userId: string;
	mealType: string;
	customMealTypeId: string | null;
	startMinute: number;
	endMinute: number;
	sortOrder: number;
};

export type DexieUserPreferences = {
	userId: string;
	showChartWidget: boolean;
	showFavoritesWidget: boolean;
	showSupplementsWidget: boolean;
	showWeightWidget: boolean;
	showMealBreakdownWidget: boolean;
	showTopFoodsWidget: boolean;
	showSleepWidget: boolean;
	showFastingWidget: boolean;
	showDayPropertiesWidget: boolean;
	showWaterWidget: boolean;
	showActivityWidget: boolean;
	showNotesWidget: boolean;
	showRecipeSuggestionsWidget: boolean;
	showRatingPromptWidget?: boolean;
	widgetOrder: string[];
	mealOrder: string[];
	startPage: string;
	favoriteTapAction: string;
	favoriteMealAssignmentMode: string;
	visibleNutrients: string[];
	pinnedInsights: string[];
	updatedAt: string | null;
	locale: string | null;
	timeZone: string | null;
	biologicalSex: 'male' | 'female' | null;
	waterGoalMl?: number | null;
	activityGoalAdjustment?: boolean;
	activityCreditPercent?: number;
	todayHeroFigure?: string;
	nutrientReferenceSet?: string;
	customNutrientReferences?: Record<string, number> | null;
	aiTaskProcessor?: string;
	aiTaskProcessorKind?: string;
	claude?: {
		available: boolean;
		remainingBudgetUsd?: number;
		chat?: { available: boolean; blockedReason?: string };
	};
	/** This device saw the account without access to the assistant (see aiUnlock). */
	aiUnlockPending?: boolean;
	aiTaskAutoLog?: boolean;
	aiResearchNutrients?: boolean;
	aiWebResearch?: boolean;
	aiRealServings?: boolean;
	aiTaskCreateFoods?: boolean;
	/** Absent when the server does not know the training module yet. */
	trainingEnabled?: boolean;
	showTrainingWidget?: boolean;
	effortPrompt?: string;
	effortScale?: string;
	hiddenMuscles?: string[];
	trainingNotes?: string[];
	maxHeartRate?: number | null;
	maxHeartRateSource?: string | null;
	chatAutoApproveAll?: boolean;
	chatAutoApproveDiaryDeletes?: boolean;
	chatAutoApproveLibraryDeletes?: boolean;
	chatAutoApproveLibraryChanges?: boolean;
	chatAutoApproveBulkChanges?: boolean;
	chatAutoApprovePreferences?: boolean;
	favoriteMealTimeframes: DexieFavoriteMealTimeframe[];
};

// ── Training ───────────────────────────────────────────────────────
export type {
	TrainingExercise as DexieTrainingExercise,
	TrainingGoal as DexieTrainingGoal,
	TrainingMeasurement as DexieTrainingMeasurement,
	TrainingPlan as DexieTrainingPlan,
	TrainingSession as DexieTrainingSession
} from '$lib/training/types';

// ── Custom Meal Types ──────────────────────────────────────────────
export type DexieCustomMealType = {
	id: string;
	userId: string;
	name: string;
	sortOrder: number;
	createdAt: string | null;
};

// ── Supplements ────────────────────────────────────────────────────
export type DexieSupplementIngredient = {
	id: string;
	supplementId: string;
	foodId: string;
	servings: number;
	sortOrder: number;
	food: DexieFood;
};

export type DexieSupplement = {
	id: string;
	userId: string;
	name: string;
	/** Recurrence rule (RRULE subset); absent on copies cached before it existed, then the legacy fields decide. */
	scheduleRule?: string | null;
	scheduleType: string;
	scheduleDays: number[] | null;
	scheduleStartDate: string | null;
	isActive: boolean;
	sortOrder: number;
	timeOfDay: string | null;
	/** Local wall-clock 'HH:MM' reminder times; mobile-only delivery. */
	reminderTimes: string[] | null;
	createdAt: string | null;
	updatedAt: string | null;
	ingredients: DexieSupplementIngredient[];
};

/** Client-side representation of a supplement being taken (derived from food_entries). */
export type DexieSupplementLog = {
	supplementId: string;
	date: string;
	takenAt: string;
	entryIds: string[];
};

// ── Reminders ──────────────────────────────────────────────────────
export type DexieReminder = {
	id: string;
	userId: string;
	kind: 'weight' | 'meal' | 'sleep';
	mealType: string | null;
	time: string;
	weekdays: number[];
	enabled: boolean;
	createdAt: string | null;
	updatedAt: string | null;
};

// ── Weight ─────────────────────────────────────────────────────────
export type DexieWeightEntry = {
	id: string;
	userId: string;
	weightKg: number;
	entryDate: string;
	loggedAt: string;
	notes: string | null;
	createdAt: string | null;
	updatedAt: string | null;
};

// ── Sleep ───────────────────────────────────────────────────────────
export type DexieSleepEntry = {
	id: string;
	userId: string;
	entryDate: string;
	durationMinutes: number;
	quality: number;
	bedtime: string | null;
	wakeTime: string | null;
	wakeUps: number | null;
	sleepLatencyMinutes: number | null;
	deepSleepMinutes: number | null;
	lightSleepMinutes: number | null;
	remSleepMinutes: number | null;
	source: string | null;
	notes: string | null;
	loggedAt: string;
	createdAt: string | null;
	updatedAt: string | null;
};

// ── Fasting Sessions ──────────────────────────────────────────────
// Completed fasts only. The running fast lives in localStorage and never
// reaches Dexie or the server until it is ended.
export type DexieFastingSession = {
	id: string;
	userId: string;
	startedAt: string;
	endedAt: string;
	targetHours: number;
	createdAt?: string | null;
	updatedAt?: string | null;
};

// ── Day Properties ────────────────────────────────────────────────
export type DexieDayProperties = {
	date: string;
	isFastingDay: boolean;
	notes?: string | null;
	waterMl?: number | null;
	activityCalories?: number | null;
	activityCaloriesSource?: 'manual' | 'apple_health' | 'health_connect' | null;
	activityNote?: string | null;
};

// ── Sync Queue (replaces bissbilanz-offline IndexedDB) ─────────────
export type DexieSyncQueueItem = {
	id?: number;
	method: string;
	url: string;
	body: string;
	createdAt: number;
	affectedTable?: string;
	affectedId?: string;
	failedAt?: number;
	failureReason?: string;
	/**
	 * Stable per-mutation key sent as `Idempotency-Key`. Constant across every
	 * retry so the server dedupes replays instead of applying the write twice.
	 */
	idempotencyKey?: string;
	/**
	 * ISO-8601 instant the user made the edit, sent as `X-Client-Edited-At` for
	 * last-write-wins conflict resolution.
	 */
	clientEditedAt?: string;
	/** Transient-failure retry count, used to drive exponential backoff. */
	retryCount?: number;
	/** Epoch ms before which this item should not be retried (backoff gate). */
	nextAttemptAt?: number;
	/** Answers that blame this request (a 500), not a server that is down. */
	serverErrors?: number;
};

// ── Outbox (chat messages and AI tasks the server has not accepted yet) ─
export type DexieOutboxItem = OutboxItem;

/** A food or recipe photo the server does not have yet, under the name its rows and writes use. */
export type DexieWaitingPhoto = {
	id: string;
	photo: StoredPhoto;
	purpose?: 'recipe_step';
	keptAt: number;
	uploaded: UploadedPhotos | null;
	/** Something on the server uses the upload, so it stays there. */
	attached?: boolean;
};

/** The last answer of the server for something that is not mirrored row by row. */
export type DexieSnapshot = {
	key: string;
	savedAt: number;
	value: unknown;
};

// ── Sync Metadata ──────────────────────────────────────────────────
export type DexieSyncMeta = {
	tableName: string;
	lastSyncedAt: number;
	/** Stores the full userId string for the __userId sentinel row. */
	userId?: string;
	/** foods delta sync: highest serverModifiedAt seen; the next sync resumes just before it. */
	deltaCursor?: string;
	/** foods delta sync: epoch ms of the last deletion reconciliation against /api/foods/ids. */
	reconciledAt?: number;
};
