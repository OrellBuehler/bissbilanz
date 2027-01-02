import Dexie, { type EntityTable } from 'dexie';
import * as Sentry from '@sentry/sveltekit';
import { clearWorkoutDrafts } from '$lib/training/draft';
import type {
	DexieFood,
	DexieFoodEntry,
	DexieRecipe,
	DexieRecipeIngredient,
	DexieRecipeStep,
	DexieUserGoals,
	DexieUserPreferences,
	DexieCustomMealType,
	DexieSupplement,
	DexieSupplementLog,
	DexieWeightEntry,
	DexieSleepEntry,
	DexieDayProperties,
	DexieFastingSession,
	DexieReminder,
	DexiePlannedMeal,
	DexieShoppingItem,
	DexieShoppingPref,
	DexieTrainingExercise,
	DexieTrainingGoal,
	DexieTrainingMeasurement,
	DexieTrainingPlan,
	DexieTrainingSession,
	DexieSyncQueueItem,
	DexieSyncMeta,
	DexieOutboxItem,
	DexieWaitingPhoto,
	DexieSnapshot
} from './types';

type BissbilanzDB = Dexie & {
	foods: EntityTable<DexieFood, 'id'>;
	foodEntries: EntityTable<DexieFoodEntry, 'id'>;
	recipes: EntityTable<DexieRecipe, 'id'>;
	recipeIngredients: EntityTable<DexieRecipeIngredient, 'id'>;
	recipeSteps: EntityTable<DexieRecipeStep, 'id'>;
	userGoals: EntityTable<DexieUserGoals, 'userId'>;
	userPreferences: EntityTable<DexieUserPreferences, 'userId'>;
	customMealTypes: EntityTable<DexieCustomMealType, 'id'>;
	supplements: EntityTable<DexieSupplement, 'id'>;
	supplementLogs: EntityTable<DexieSupplementLog, 'supplementId'>;
	weightEntries: EntityTable<DexieWeightEntry, 'id'>;
	sleepEntries: EntityTable<DexieSleepEntry, 'id'>;
	dayProperties: EntityTable<DexieDayProperties, 'date'>;
	fastingSessions: EntityTable<DexieFastingSession, 'id'>;
	reminders: EntityTable<DexieReminder, 'id'>;
	plannedMeals: EntityTable<DexiePlannedMeal, 'id'>;
	shoppingItems: EntityTable<DexieShoppingItem, 'id'>;
	shoppingPrefs: EntityTable<DexieShoppingPref, 'key'>;
	trainingSessions: EntityTable<DexieTrainingSession, 'id'>;
	trainingPlans: EntityTable<DexieTrainingPlan, 'id'>;
	trainingGoals: EntityTable<DexieTrainingGoal, 'id'>;
	trainingExercises: EntityTable<DexieTrainingExercise, 'id'>;
	trainingMeasurements: EntityTable<DexieTrainingMeasurement, 'id'>;
	syncQueue: EntityTable<DexieSyncQueueItem, 'id'>;
	syncMeta: EntityTable<DexieSyncMeta, 'tableName'>;
	outbox: EntityTable<DexieOutboxItem, 'id'>;
	waitingPhotos: EntityTable<DexieWaitingPhoto, 'id'>;
	snapshots: EntityTable<DexieSnapshot, 'key'>;
};

const db = new Dexie('bissbilanz') as BissbilanzDB;

db.version(1).stores({
	foods: 'id, name, barcode, isFavorite, updatedAt',
	foodEntries: 'id, date, mealType, foodId, recipeId, createdAt',
	recipes: 'id, name, isFavorite, updatedAt',
	recipeIngredients: 'id, recipeId, foodId',
	userGoals: 'userId',
	userPreferences: 'userId',
	customMealTypes: 'id, sortOrder',
	supplements: 'id, isActive, sortOrder',
	supplementLogs: 'id, supplementId, date, [supplementId+date]',
	weightEntries: 'id, entryDate, loggedAt',
	syncQueue: '++id, createdAt',
	syncMeta: 'tableName'
});

// Additive: only new/changed stores need to be listed; existing v1 stores are preserved
db.version(2).stores({
	dayProperties: 'date'
});

db.version(3).stores({
	sleepEntries: 'id, entryDate, loggedAt'
});

// v4: supplements are now nutrient-backed (kind on foods). Existing foods rows
// from v3 lack `kind` — backfill with 'food' so kind-filtered queries don't hide
// them. supplementLogs is DROPPED here (recreated in v6 with a compound key):
// Dexie cannot change a table's primary key in place, so the old `id`-keyed table
// must be deleted and re-added across two versions. Old logs are discarded — the
// server resyncs them on next fetch.
db.version(4)
	.stores({
		foods: 'id, name, barcode, isFavorite, kind, updatedAt',
		supplementLogs: null
	})
	.upgrade(async (tx) => {
		await tx
			.table('foods')
			.toCollection()
			.modify((food: { kind?: string }) => {
				if (!food.kind) food.kind = 'food';
			});
	});

// v5: syncQueue gains a failedAt index — failed writes are parked (dead-letter)
// instead of deleted, so the user can retry or discard them explicitly.
db.version(5).stores({
	syncQueue: '++id, createdAt, failedAt'
});

// v6: recreate supplementLogs with a compound primary key ([supplementId+date]) —
// one log per supplement per day. Split from v4's drop because Dexie models a
// primary-key change as delete-then-create across separate versions. Users
// upgrading from schema v1–v3 previously crashed here with "Not yet support for
// changing primary key" (Sentry BISSBILANZ-1T); fresh installs are unaffected.
db.version(6).stores({
	supplementLogs: '[supplementId+date], supplementId, date'
});

// v7: sync queue items gain idempotency + conflict-resolution + backoff fields.
// `nextAttemptAt` is indexed so the drain query can cheaply skip items still in
// their exponential-backoff window. Existing rows are backfilled so they keep
// draining (key/editedAt absent on legacy items is fine — the server falls back
// to its pre-idempotency behaviour for those).
db.version(7)
	.stores({
		syncQueue: '++id, createdAt, failedAt, nextAttemptAt'
	})
	.upgrade(async (tx) => {
		await tx
			.table('syncQueue')
			.toCollection()
			.modify((item: { retryCount?: number; nextAttemptAt?: number }) => {
				item.retryCount ??= 0;
				item.nextAttemptAt ??= 0;
			});
	});

// v8: completed fasting sessions mirror, so the fasting page renders and edits
// offline. The running fast is not stored here — it stays in localStorage until
// it is ended, matching the mobile apps.
db.version(8).stores({
	fastingSessions: 'id, startedAt'
});

// v9: general logging reminders (weight/meal/sleep), synced across devices.
db.version(9).stores({
	reminders: 'id, kind, enabled'
});

// v10: recipe cooking steps mirror (ordered by sortOrder, keyed to their recipe).
db.version(10).stores({
	recipeSteps: 'id, recipeId'
});

// v11: food mirror that scales to 100k rows. `brand` and `*labels` back the
// tiered search (name prefix, label, brand) without loading rows; `favKey` is a
// numeric stand-in for `isFavorite` (booleans are not valid IndexedDB keys, so
// the old isFavorite index never matched anything) and `[kind+name]` serves the
// paged foods list. `favKey` and `kind` are kept in step with the row by the
// foods hooks below; existing rows are backfilled here.
db.version(11)
	.stores({
		foods: 'id, name, barcode, isFavorite, kind, updatedAt, brand, *labels, favKey, [kind+name]'
	})
	.upgrade(async (tx) => {
		await tx
			.table('foods')
			.toCollection()
			.modify((food: { kind?: string; isFavorite?: boolean; favKey?: 1 }) => {
				food.kind ||= 'food';
				if (food.isFavorite) food.favKey = 1;
			});
	});

// v12: recipe labels, so the recipe pickers match a label offline like foods do.
db.version(12).stores({
	recipes: 'id, name, isFavorite, updatedAt, *labels'
});

// v13: `rating` serves the Rated tab; unrated foods (null or absent) are not in the index.
db.version(13).stores({
	foods:
		'id, name, barcode, isFavorite, kind, updatedAt, brand, *labels, favKey, [kind+name], rating'
});

// v14: the meal plan and shopping list; entries are looked up by the planned meal they log.
db.version(14).stores({
	foodEntries: 'id, date, mealType, foodId, recipeId, createdAt, plannedMealId',
	plannedMeals: 'id, date, foodId, recipeId',
	shoppingItems: 'id',
	shoppingPrefs: 'key'
});

// v15: workouts, plans, goals, own exercises and measurements. The running workout is
// not stored here: it stays in localStorage until it is finished, like the running fast.
db.version(15).stores({
	trainingSessions: 'id, date, startedAt',
	trainingPlans: 'id',
	trainingGoals: 'id, startDate',
	trainingExercises: 'id',
	trainingMeasurements: 'id, date'
});

// v16: what the user sends to the assistant while the server cannot be reached and food and
// recipe photos picked meanwhile, and the last copy of chats, AI tasks and figures to read.
db.version(16).stores({
	outbox: 'id',
	waitingPhotos: 'id',
	snapshots: 'key, savedAt'
});

db.foods.hook('creating', (_primKey, obj) => {
	obj.kind ||= 'food';
	if (obj.isFavorite) obj.favKey = 1;
	else delete obj.favKey;
});

db.foods.hook('updating', (mods, _primKey, obj) => {
	const next = mods as Partial<DexieFood>;
	const isFavorite = 'isFavorite' in next ? next.isFavorite : obj.isFavorite;
	const kind = 'kind' in next ? next.kind : obj.kind;
	return { favKey: isFavorite ? 1 : undefined, kind: kind || 'food' };
});

export { db };

/**
 * Clear all user data from Dexie and the running workout from localStorage (e.g. on
 * logout). Uses a transaction for atomicity.
 */
export async function clearAllData(): Promise<void> {
	clearWorkoutDrafts();
	await db.transaction('rw', db.tables, async () => {
		await Promise.all(db.tables.map((table) => table.clear()));
	});
}

/** Clear all Workbox/PWA Cache Storage entries (e.g. on logout or user switch). */
export async function clearCacheStorage(): Promise<void> {
	if (typeof caches === 'undefined') return;
	const keys = await caches.keys();
	// The app's own files hold nothing of the user, and it does not start offline without them.
	const personal = keys.filter((key) => !key.startsWith('workbox-precache'));
	await Promise.all(personal.map((key) => caches.delete(key)));
}

/**
 * Ensure cached data belongs to the current user.
 * If a different user logs in on the same device, clear all stale data.
 */
export async function ensureUserScope(userId: string): Promise<void> {
	const USER_KEY = '__userId';
	const stored = await db.syncMeta.get(USER_KEY);

	if (stored && stored.userId !== userId) {
		// Different user — clear all cached data to prevent leaks
		await clearAllData();
		await clearCacheStorage().catch((err) => Sentry.captureException(err, { level: 'warning' }));
	}
	await db.syncMeta.put({ tableName: USER_KEY, lastSyncedAt: 0, userId });
}

/**
 * Migrate pending items from the old `bissbilanz-offline` IndexedDB to Dexie's syncQueue.
 * Call once at app startup. Deletes the old database after migration.
 */
export async function migrateOldOfflineQueue(): Promise<void> {
	if (typeof indexedDB === 'undefined') return;

	const OLD_DB_NAME = 'bissbilanz-offline';
	const OLD_STORE_NAME = 'requests';

	try {
		// Try to open the old database
		const oldDb = await new Promise<IDBDatabase | null>((resolve) => {
			const req = indexedDB.open(OLD_DB_NAME, 1);
			req.onupgradeneeded = () => {
				// If we're creating it for the first time, it doesn't exist — close and delete
				req.transaction?.abort();
				resolve(null);
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
		});

		if (!oldDb) {
			// Old database doesn't exist — clean up any partial creation
			indexedDB.deleteDatabase(OLD_DB_NAME);
			return;
		}

		// Check if the store exists
		if (!oldDb.objectStoreNames.contains(OLD_STORE_NAME)) {
			oldDb.close();
			indexedDB.deleteDatabase(OLD_DB_NAME);
			return;
		}

		// Read all pending items
		const items = await new Promise<
			Array<{ method: string; url: string; body: string; createdAt: number }>
		>((resolve, reject) => {
			const tx = oldDb.transaction(OLD_STORE_NAME, 'readonly');
			const store = tx.objectStore(OLD_STORE_NAME);
			const req = store.getAll();
			req.onsuccess = () => resolve(req.result ?? []);
			req.onerror = () => reject(req.error);
		});

		// Migrate items to new Dexie syncQueue
		if (items.length > 0) {
			await db.syncQueue.bulkAdd(
				items.map((item) => ({
					method: item.method,
					url: item.url,
					body: item.body,
					createdAt: item.createdAt
				}))
			);
		}

		oldDb.close();
		indexedDB.deleteDatabase(OLD_DB_NAME);
	} catch (err) {
		// Best-effort migration — don't crash the app
		Sentry.captureException(err, { extra: { context: 'migrateOldOfflineQueue' } });
	}
}
