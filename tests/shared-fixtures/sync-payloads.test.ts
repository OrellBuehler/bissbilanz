/**
 * The server-generated sync fixtures (tests/fixtures/sync, docs/api-stability.md) applied
 * through the web's real services into Dexie. Every case must land as many rows as the
 * server sent, each field equal to what was sent unless the reader lists it as not
 * mirrored, with no exception reaching Sentry. Android (SyncPayloadFixturesTest) and iOS
 * (SyncFixtureTests) decode the same files. Files the web does not mirror carry a reason.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
	loadSyncFixture,
	syncFixtureFiles,
	syncItems,
	type SyncCase,
	type SyncFixture
} from './helpers';
import type { Table } from 'dexie';
import type { DexieFood, DexieRecipe } from '$lib/db/types';

type Answer = { status: number; body: unknown };
type Route = (opts: any) => Answer | undefined;

const h = vi.hoisted(() => ({
	reported: [] as unknown[],
	routes: new Map<string, Route>()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: (err: unknown) => {
		h.reported.push(err);
	},
	captureMessage: (message: string) => {
		h.reported.push(message);
	},
	addBreadcrumb: () => {}
}));

function respond(method: string, path: string, opts: unknown) {
	const answer = h.routes.get(`${method} ${path}`)?.(opts ?? {});
	if (!answer) {
		return Promise.resolve({
			data: undefined,
			error: { error: 'unscripted' },
			response: new Response(null, { status: 404 })
		});
	}
	const text =
		answer.body === null || answer.body === undefined ? null : JSON.stringify(answer.body);
	const ok = answer.status < 300;
	return Promise.resolve({
		data: ok && text ? JSON.parse(text) : undefined,
		error: ok ? undefined : JSON.parse(text ?? '{}'),
		response: new Response(text, {
			status: answer.status,
			headers: text ? { 'content-type': 'application/json' } : undefined
		})
	});
}

vi.mock('$lib/api/client', () => ({
	api: {
		GET: (path: string, opts?: unknown) => respond('GET', path, opts),
		POST: (path: string, opts?: unknown) => respond('POST', path, opts),
		PUT: (path: string, opts?: unknown) => respond('PUT', path, opts),
		PATCH: (path: string, opts?: unknown) => respond('PATCH', path, opts),
		DELETE: (path: string, opts?: unknown) => respond('DELETE', path, opts)
	}
}));

const { db } = await import('$lib/db');
const { foodService } = await import('$lib/services/food-service.svelte');
const { recipeService } = await import('$lib/services/recipe-service.svelte');
const { entryService } = await import('$lib/services/entry-service.svelte');
const { mealTypeService } = await import('$lib/services/meal-type-service.svelte');
const { goalsService } = await import('$lib/services/goals-service.svelte');
const { preferencesService } = await import('$lib/services/preferences-service.svelte');
const { trainingService } = await import('$lib/services/training-service.svelte');
const { weightService } = await import('$lib/services/weight-service.svelte');
const { sleepService } = await import('$lib/services/sleep-service.svelte');
const { fastingService } = await import('$lib/services/fasting-service.svelte');
const { supplementService } = await import('$lib/services/supplement-service.svelte');
const { dayPropertiesService } = await import('$lib/services/day-properties-service.svelte');
const { favoritesService } = await import('$lib/services/favorites-service.svelte');
const { reminderService } = await import('$lib/services/reminder-service.svelte');
const { mealPlanService } = await import('$lib/services/meal-plan-service.svelte');
const { shoppingService } = await import('$lib/services/shopping-service.svelte');

const FUTURE_FIELD = 'zzFutureField';
const SEEDED = '2026-03-01T09:00:00.000Z';

/** A fixture value without the future field the `_future` variants add on every object. */
function strip(value: any): any {
	if (Array.isArray(value)) return value.map(strip);
	if (value === null || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => key !== FUTURE_FIELD)
			.map(([key, item]) => [key, strip(item)])
	);
}

const without = (value: Record<string, unknown>, keys: string[]) =>
	Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

const serverCase = (file: string, pick: (c: SyncCase) => boolean) => {
	const found = loadSyncFixture(file).cases.find((c) => c.variant === 'server' && pick(c));
	if (!found) throw new Error(`${file}: no matching server case`);
	return found;
};

const answer = (c: SyncCase): Answer => ({ status: c.status, body: c.body });
const route = (signature: string, fn: Route) => h.routes.set(signature, fn);
const always = (c: SyncCase) => () => answer(c);

const food = (id: string, extra: Record<string, unknown> = {}) =>
	({
		id,
		userId: 'u',
		name: `Local ${id}`,
		brand: null,
		kind: 'food' as const,
		servingSize: 100,
		servingUnit: 'g',
		calories: 1,
		protein: 0,
		carbs: 0,
		fat: 0,
		fiber: 0,
		barcode: null,
		isFavorite: false,
		createdAt: null,
		updatedAt: null,
		...extra
	}) as DexieFood;

const recipe = (id: string, extra: Record<string, unknown> = {}) =>
	({
		id,
		userId: 'u',
		name: `Local ${id}`,
		totalServings: 1,
		isFavorite: false,
		imageUrl: null,
		cookedWeight: null,
		calories: 0,
		protein: 0,
		carbs: 0,
		fat: 0,
		fiber: 0,
		createdAt: null,
		updatedAt: null,
		...extra
	}) as DexieRecipe;

const localEntry = (id: string, date: string) => ({
	id,
	foodId: null,
	recipeId: null,
	date,
	mealType: 'Lunch',
	servings: 1,
	notes: null,
	foodName: 'stale',
	calories: 1,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0,
	servingSize: null,
	servingUnit: null,
	createdAt: null
});

type Reader = {
	apply: (c: SyncCase) => Promise<void>;
	rows: (c: SyncCase) => Promise<any[]>;
	/** The id a fixture item and its mirrored row share (`id` by default). */
	itemKey?: (item: any) => string;
	rowKey?: (row: any) => string;
	/** What the mirrored row must contain for a fixture item; null when only its presence counts. */
	expected?: (item: any, c: SyncCase) => Record<string, unknown> | null;
	check?: (c: SyncCase) => Promise<void>;
};
type Skip = { skip: string };

const FOODS = 'sync-response-get-api-foods.json';
const FOOD_IDS = 'sync-response-get-api-foods-ids.json';
const RECIPE_DETAIL = 'sync-response-get-api-recipes-id.json';

const idsFor = (c: SyncCase) => serverCase(FOOD_IDS, (ids) => ids.request.who === c.request.who);

/** One delta page, then the id list; reconciliation runs because the mirror is fresh. */
function foodFeed(page: Answer, ids: Answer) {
	route('GET /api/foods', (opts) =>
		opts.params?.query?.after
			? { status: 200, body: { foods: [], total: 0, nextCursor: null } }
			: page
	);
	route('GET /api/foods/ids', () => ids);
}

const recipeDetailRoute = () =>
	route('GET /api/recipes/{id}', (opts) => {
		const detail = loadSyncFixture(RECIPE_DETAIL).cases.find(
			(c) => c.variant === 'server' && c.request.path?.id === opts.params.path.id
		);
		return detail ? answer(detail) : undefined;
	});

async function expectRecipeChildren(item: any) {
	if (Array.isArray(item.ingredients)) {
		const rows = await db.recipeIngredients.where('recipeId').equals(item.id).sortBy('sortOrder');
		expect(rows).toMatchObject(
			strip(item.ingredients).map((ing: Record<string, unknown>) => ({ ...ing, recipeId: item.id }))
		);
	}
	if (Array.isArray(item.steps)) {
		const rows = await db.recipeSteps.where('recipeId').equals(item.id).sortBy('sortOrder');
		expect(rows).toMatchObject(
			strip(item.steps).map((step: Record<string, unknown>) => ({ ...step, recipeId: item.id }))
		);
	}
}

const recipeRow = (item: any) => without(strip(item), ['ingredients', 'steps']);

/** A queued delete: the local row goes first, whatever the server answers. */
function deleteReader(
	signature: string,
	table: () => Table<any, any>,
	remove: (id: string) => Promise<unknown>
): Reader {
	return {
		apply: async (c) => {
			const id = c.request.path!.id;
			await table().put({ id });
			route(signature, always(c));
			await remove(id);
		},
		rows: async (c) => table().where('id').equals(c.request.path!.id).toArray(),
		check: async (c) => expect(await table().get(c.request.path!.id)).toBeUndefined()
	};
}

/** A queued edit: the server's copy replaces the local row. */
function patchReader(
	signature: string,
	table: () => Table<any, any>,
	update: (id: string, body: any) => Promise<unknown>
): Reader {
	return {
		apply: async (c) => {
			const id = c.request.path!.id;
			await table().put({ id, name: 'stale', updatedAt: null });
			route(signature, always(c));
			await update(id, c.request.body);
		},
		rows: () => table().toArray()
	};
}

function labelsReader(
	signature: string,
	table: () => Table<any, any>,
	local: (id: string) => object,
	setLabels: (id: string, labels: string[]) => Promise<string[]>
): Reader {
	return {
		apply: async (c) => {
			const id = c.request.path!.id;
			await table().put(local(id));
			route(signature, always(c));
			expect(await setLabels(id, c.request.body.labels)).toEqual(c.body.dropped);
		},
		rows: async (c) => (await table().get(c.request.path!.id))?.labels ?? [],
		itemKey: (label: string) => label,
		rowKey: (label: string) => label,
		expected: () => null
	};
}

const PREFERENCES_NOT_MIRRORED = ['userId', 'correlationWindowDays', 'caloricLagDaysOverride'];
const TIMEFRAME_NOT_MIRRORED = ['startTime', 'endTime'];

const readers: Record<string, Reader | Skip> = {
	'sync-response-delete-api-entries-id.json': {
		apply: async (c) => {
			const id = c.request.path!.id;
			await db.foodEntries.put(localEntry(id, '2026-03-02'));
			route('DELETE /api/entries/{id}', always(c));
			await entryService.delete(id);
		},
		rows: async (c) => db.foodEntries.where('id').equals(c.request.path!.id).toArray()
	},
	'sync-response-delete-api-foods-id.json': {
		apply: async (c) => {
			const id = c.request.path!.id;
			await db.foods.put(food(id));
			route('DELETE /api/foods/{id}', always(c));
			await foodService.delete(id);
		},
		rows: async (c) => db.foods.where('id').equals(c.request.path!.id).toArray()
	},
	[FOODS]: {
		apply: async (c) => {
			for (const id of c.removedIds ?? []) await db.foods.put(food(id));
			const barcode = c.request.query?.barcode;
			if (barcode) {
				route('GET /api/foods', always(c));
				await foodService.findByBarcode(barcode);
				return;
			}
			foodFeed(answer(c), answer(idsFor(c)));
			await foodService.refresh();
		},
		rows: () => db.foods.toArray()
	},
	[FOOD_IDS]: {
		apply: async (c) => {
			for (const id of [...c.body.ids, 'f00d0000-0000-4000-8000-0000000000ff']) {
				await db.foods.put(food(id));
			}
			foodFeed({ status: 200, body: { foods: [], total: 0, nextCursor: null } }, answer(c));
			await foodService.refresh();
		},
		rows: () => db.foods.toArray(),
		itemKey: (id: string) => id,
		expected: () => null
	},
	'sync-response-get-api-foods-id.json': {
		apply: async (c) => {
			route('GET /api/foods/{id}', always(c));
			await foodService.refreshById(c.request.path!.id);
		},
		rows: () => db.foods.toArray()
	},
	'sync-response-get-api-recipes.json': {
		apply: async (c) => {
			route('GET /api/recipes', always(c));
			recipeDetailRoute();
			await recipeService.refresh();
		},
		rows: () => db.recipes.toArray(),
		check: async (c) => {
			for (const item of syncItems(loadSyncFixture('sync-response-get-api-recipes.json'), c.body)) {
				if (!item.stepCount) continue;
				const detail = serverCase(RECIPE_DETAIL, (d) => d.request.path?.id === item.id);
				await expectRecipeChildren(detail.body.recipe);
			}
		}
	},
	[RECIPE_DETAIL]: {
		apply: async (c) => {
			route('GET /api/recipes/{id}', always(c));
			await recipeService.refreshById(c.request.path!.id);
		},
		rows: () => db.recipes.toArray(),
		expected: recipeRow,
		check: async (c) => expectRecipeChildren(c.body.recipe)
	},
	'sync-response-get-api-entries.json': {
		apply: async (c) => {
			const date = c.request.query!.date;
			for (const id of c.removedIds ?? []) await db.foodEntries.put(localEntry(id, date));
			route('GET /api/entries', always(c));
			await entryService.refresh(date);
		},
		rows: (c) => db.foodEntries.where('date').equals(c.request.query!.date).toArray(),
		expected: (item, c) => ({ ...strip(item), date: c.request.query!.date })
	},
	'sync-response-get-api-entries-range.json': {
		skip: 'the web never requests it: the insights pages load ranges on the server'
	},
	'sync-response-get-api-meal-types.json': {
		apply: async (c) => {
			route('GET /api/meal-types', always(c));
			mealTypeService.refresh();
			await vi.waitFor(async () => expect(await db.customMealTypes.count()).toBe(c.count));
		},
		rows: () => db.customMealTypes.toArray()
	},
	'sync-response-get-api-goals.json': {
		apply: async (c) => {
			route('GET /api/goals', always(c));
			await goalsService.refresh();
		},
		rows: () => db.userGoals.toArray(),
		itemKey: () => 'goals',
		rowKey: () => 'goals'
	},
	'sync-response-get-api-preferences.json': {
		apply: async (c) => {
			route('GET /api/preferences', always(c));
			await preferencesService.refresh();
		},
		rows: () => db.userPreferences.toArray(),
		itemKey: () => 'me',
		rowKey: (row) => row.userId,
		expected: (item) => {
			const p = without(strip(item), PREFERENCES_NOT_MIRRORED);
			if (Array.isArray(p.favoriteMealTimeframes)) {
				p.favoriteMealTimeframes = p.favoriteMealTimeframes.map((t) =>
					without(t, TIMEFRAME_NOT_MIRRORED)
				);
			}
			return p;
		},
		check: async (c) => {
			const row = await db.userPreferences.get('me');
			expect(row?.claude).toMatchObject(strip(c.body.claude ?? { available: false }));
		}
	},
	'sync-response-get-api-weight.json': {
		apply: async (c) => {
			route('GET /api/weight', always(c));
			await weightService.refresh();
		},
		rows: () => db.weightEntries.toArray()
	},
	'sync-response-get-api-sleep.json': {
		apply: async (c) => {
			route('GET /api/sleep', always(c));
			await sleepService.refresh();
		},
		rows: () => db.sleepEntries.toArray()
	},
	'sync-response-get-api-fasts.json': {
		apply: async (c) => {
			route('GET /api/fasts', always(c));
			await fastingService.refresh();
		},
		rows: () => db.fastingSessions.toArray()
	},
	'sync-response-get-api-supplements.json': {
		apply: async (c) => {
			route('GET /api/supplements', always(c));
			supplementService.refresh();
			await vi.waitFor(async () => {
				expect(await db.supplements.count()).toBe(c.count);
				expect(await db.foods.count()).toBe(backingFoods(c.body.supplements).length);
			});
		},
		rows: () => db.supplements.toArray(),
		check: async (c) => {
			for (const backing of backingFoods(c.body.supplements)) {
				expect(await db.foods.get(backing.id)).toMatchObject(strip(backing));
			}
		}
	},
	'sync-response-get-api-supplements-date-checklist.json': {
		apply: async (c) => {
			route('GET /api/supplements/{date}/checklist', always(c));
			supplementService.refreshChecklist(c.request.path!.date);
			const taken = c.body.checklist.filter((i: any) => i.taken && i.takenAt).length;
			await vi.waitFor(async () => {
				expect(await db.supplements.count()).toBe(c.count);
				expect(await db.supplementLogs.count()).toBe(taken);
			});
		},
		rows: () => db.supplements.toArray(),
		itemKey: (item) => item.supplement.id,
		expected: (item) => strip(item.supplement),
		check: async (c) => {
			for (const item of c.body.checklist) {
				const log = await db.supplementLogs.get([item.supplement.id, c.request.path!.date]);
				expect(log?.takenAt ?? null).toBe(item.taken ? item.takenAt : null);
			}
		}
	},
	'sync-response-get-api-supplements-history.json': {
		skip: 'rendered straight from the response by the supplement history page, never mirrored'
	},
	'sync-response-get-api-day-properties.json': {
		apply: async (c) => {
			const date = c.request.query!.date;
			await db.dayProperties.put({ date, isFastingDay: true, notes: 'stale' });
			route('GET /api/day-properties', always(c));
			await dayPropertiesService.refresh(date);
		},
		rows: (c) => db.dayProperties.where('date').equals(c.request.query!.date).toArray(),
		itemKey: (item) => item.date,
		rowKey: (row) => row.date
	},
	'sync-response-get-api-day-properties-range.json': {
		skip: 'the web never requests it: the insights pages load ranges on the server'
	},
	'sync-response-get-api-favorites.json': {
		apply: async (c) => {
			for (const item of c.body.foods ?? []) await db.foods.put(food(item.id));
			for (const item of c.body.recipes ?? []) await db.recipes.put(recipe(item.id));
			await db.foods.put(food('f00d0000-0000-4000-8000-0000000000ff', { isFavorite: true }));
			await db.recipes.put(recipe('ec1e0000-0000-4000-8000-0000000000ff', { isFavorite: true }));
			route('GET /api/favorites', always(c));
			await favoritesService.refresh();
		},
		rows: async () => [
			...(await db.foods.where('favKey').equals(1).toArray()),
			...(await db.recipes.filter((r) => r.isFavorite).toArray())
		],
		expected: () => null
	},
	'sync-response-get-api-reminders.json': {
		apply: async (c) => {
			route('GET /api/reminders', always(c));
			await reminderService.refresh();
		},
		rows: () => db.reminders.toArray()
	},
	'sync-response-get-api-training-sessions.json': {
		apply: async (c) => {
			route('GET /api/training/sessions', (opts) =>
				opts.params?.query?.before && c.request.query?.before !== opts.params.query.before
					? { status: 200, body: { sessions: [], nextBefore: null } }
					: answer(c)
			);
			await trainingService.refreshSessions();
		},
		rows: () => db.trainingSessions.toArray()
	},
	'sync-response-get-api-training-exercises.json': {
		apply: async (c) => {
			route('GET /api/training/exercises', always(c));
			await trainingService.refreshExercises();
		},
		rows: () => db.trainingExercises.toArray()
	},
	'sync-response-put-api-training-sessions-id.json': {
		skip: 'the web queues the write, reads only its status and re-reads the list'
	},
	'sync-response-put-api-training-exercises-id.json': {
		skip: 'the web queues the write, reads only its status and re-reads the list'
	},
	'sync-response-delete-api-training-sessions-id.json': {
		skip: 'the web queues the delete and reads only its status'
	},
	'sync-response-post-api-entries.json': {
		skip: 'the web reads only the status of a create and re-reads the day (entryService.refresh)'
	},
	'sync-response-patch-api-entries-id.json': {
		skip: 'the web reads only the status of an edit and re-reads the day (entryService.refresh)'
	},
	'sync-response-post-api-foods.json': {
		apply: async (c) => {
			route('POST /api/foods', always(c));
			await foodService.create(c.request.body);
		},
		rows: () => db.foods.toArray()
	},
	'sync-response-patch-api-foods-id.json': {
		apply: async (c) => {
			const id = c.request.path!.id;
			await db.foods.put(food(id, { brand: 'stale' }));
			route('PATCH /api/foods/{id}', always(c));
			await foodService.update(id, c.request.body);
		},
		rows: () => db.foods.toArray()
	},
	'sync-response-post-api-recipes.json': {
		apply: async (c) => {
			route('POST /api/recipes', always(c));
			await recipeService.create(c.request.body);
		},
		rows: () => db.recipes.toArray(),
		expected: recipeRow,
		check: async (c) => expectRecipeChildren(c.body.recipe)
	},
	'sync-response-post-api-weight.json': {
		apply: async (c) => {
			route('POST /api/weight', always(c));
			await weightService.create(c.request.body);
		},
		rows: () => db.weightEntries.toArray()
	},
	'sync-response-post-api-sleep.json': {
		apply: async (c) => {
			route('POST /api/sleep', always(c));
			await sleepService.create(c.request.body);
		},
		rows: () => db.sleepEntries.toArray()
	},
	'sync-response-post-api-supplements-id-log.json': {
		skip: 'the web reads only the status of a log and re-reads the day (entryService.refresh)'
	},
	'sync-response-post-api-meal-types.json': {
		skip: 'the settings page reads only the status of a create and re-reads the list'
	},
	'sync-response-put-api-day-properties.json': {
		skip: 'the web reads only the status; the mirror keeps the patch it sent'
	},
	'sync-response-post-api-goals.json': {
		skip: 'the web reads only the status; the mirror keeps the form it sent'
	},
	'sync-response-patch-api-preferences.json': {
		skip: 'the web reads only the status; the mirror keeps the patch it sent'
	},
	'sync-response-post-api-fasts.json': {
		apply: async (c) => {
			route('POST /api/fasts', always(c));
			await fastingService.complete(c.request.body);
		},
		rows: () => db.fastingSessions.toArray()
	},
	'sync-response-put-api-foods-id-labels.json': labelsReader(
		'PUT /api/foods/{id}/labels',
		() => db.foods,
		(id) => food(id, { labels: ['stale'] }),
		foodService.setLabels
	),
	'sync-response-put-api-recipes-id-labels.json': labelsReader(
		'PUT /api/recipes/{id}/labels',
		() => db.recipes,
		(id) => recipe(id, { labels: ['stale'] }),
		recipeService.setLabels
	),
	'sync-response-patch-api-recipes-id.json': {
		apply: async (c) => {
			const id = c.request.path!.id;
			await db.recipes.put(recipe(id, { cookedWeight: 500 }));
			route('PATCH /api/recipes/{id}', always(c));
			expect(await recipeService.update(id, c.request.body)).toEqual({ status: 'applied' });
		},
		rows: () => db.recipes.toArray(),
		expected: recipeRow,
		check: async (c) => expectRecipeChildren(c.body.recipe)
	},
	'sync-response-delete-api-recipes-id.json': {
		apply: async (c) => {
			const id = c.request.path!.id;
			await db.recipes.put(recipe(id));
			route('DELETE /api/recipes/{id}', always(c));
			expect(await recipeService.delete(id)).toEqual(
				c.status === 409
					? { status: 'blocked', entryCount: c.body.entryCount }
					: { status: 'deleted' }
			);
		},
		rows: async (c) => db.recipes.where('id').equals(c.request.path!.id).toArray(),
		check: async (c) => {
			const kept = await db.recipes.get(c.request.path!.id);
			expect(kept === undefined).toBe(c.status !== 409);
		}
	},
	'sync-response-patch-api-weight-id.json': patchReader(
		'PATCH /api/weight/{id}',
		() => db.weightEntries,
		weightService.update
	),
	'sync-response-delete-api-weight-id.json': deleteReader(
		'DELETE /api/weight/{id}',
		() => db.weightEntries,
		weightService.delete
	),
	'sync-response-patch-api-sleep-id.json': patchReader(
		'PATCH /api/sleep/{id}',
		() => db.sleepEntries,
		sleepService.update
	),
	'sync-response-delete-api-sleep-id.json': deleteReader(
		'DELETE /api/sleep/{id}',
		() => db.sleepEntries,
		sleepService.delete
	),
	'sync-response-patch-api-fasts-id.json': patchReader(
		'PATCH /api/fasts/{id}',
		() => db.fastingSessions,
		fastingService.update
	),
	'sync-response-delete-api-fasts-id.json': deleteReader(
		'DELETE /api/fasts/{id}',
		() => db.fastingSessions,
		fastingService.delete
	),
	'sync-response-post-api-supplements.json': {
		apply: async (c) => {
			route('POST /api/supplements', always(c));
			await supplementService.create(c.request.body);
		},
		rows: () => db.supplements.toArray()
	},
	'sync-response-patch-api-supplements-id.json': patchReader(
		'PATCH /api/supplements/{id}',
		() => db.supplements,
		supplementService.update
	),
	'sync-response-delete-api-supplements-id.json': deleteReader(
		'DELETE /api/supplements/{id}',
		() => db.supplements,
		supplementService.delete
	),
	'sync-response-delete-api-supplements-id-log-date.json': {
		apply: async (c) => {
			const { id, date } = c.request.path!;
			await db.supplementLogs.put({ supplementId: id, date, takenAt: SEEDED, entryIds: [] });
			route('DELETE /api/supplements/{id}/log/{date}', always(c));
			const day = vi.fn(() => ({ status: 200, body: { entries: [] } }));
			route('GET /api/entries', day);
			await supplementService.unlog(id, date);
			await vi.waitFor(() => expect(day).toHaveBeenCalled());
		},
		rows: (c) =>
			db.supplementLogs
				.where('[supplementId+date]')
				.equals([c.request.path!.id, c.request.path!.date])
				.toArray()
	},
	'sync-response-delete-api-day-properties.json': {
		skip: 'the web never sends it: it clears a day with a PUT of nulls (dayPropertiesService.update)'
	},
	'sync-response-post-api-reminders.json': {
		apply: async (c) => {
			route('POST /api/reminders', always(c));
			await reminderService.create(c.request.body);
		},
		rows: () => db.reminders.toArray()
	},
	'sync-response-patch-api-reminders-id.json': patchReader(
		'PATCH /api/reminders/{id}',
		() => db.reminders,
		reminderService.update
	),
	'sync-response-delete-api-reminders-id.json': deleteReader(
		'DELETE /api/reminders/{id}',
		() => db.reminders,
		reminderService.delete
	),
	'sync-response-get-api-meal-plan.json': {
		apply: async (c) => {
			route('GET /api/meal-plan', always(c));
			await mealPlanService.refresh(c.request.query!.from, c.request.query!.to);
		},
		rows: () => db.plannedMeals.toArray()
	},
	'sync-response-post-api-meal-plan.json': {
		apply: async (c) => {
			route('POST /api/meal-plan', always(c));
			await mealPlanService.create(c.request.body);
		},
		rows: () => db.plannedMeals.toArray()
	},
	'sync-response-patch-api-meal-plan-id.json': patchReader(
		'PATCH /api/meal-plan/{id}',
		() => db.plannedMeals,
		mealPlanService.update
	),
	'sync-response-delete-api-meal-plan-id.json': deleteReader(
		'DELETE /api/meal-plan/{id}',
		() => db.plannedMeals,
		mealPlanService.delete
	),
	'sync-response-get-api-shopping.json': {
		apply: async (c) => {
			route('GET /api/shopping', always(c));
			await shoppingService.refresh();
		},
		rows: () => db.shoppingItems.toArray(),
		check: async (c) => {
			expect(await db.shoppingPrefs.toArray()).toEqual(
				expect.arrayContaining(
					c.body.prefs.map((pref: object) => expect.objectContaining(strip(pref)))
				)
			);
			expect(await db.shoppingPrefs.count()).toBe(c.body.prefs.length);
		}
	},
	'sync-response-post-api-shopping-items.json': {
		apply: async (c) => {
			route('POST /api/shopping/items', always(c));
			await shoppingService.create(c.request.body);
		},
		rows: () => db.shoppingItems.toArray()
	},
	'sync-response-patch-api-shopping-items-id.json': patchReader(
		'PATCH /api/shopping/items/{id}',
		() => db.shoppingItems,
		shoppingService.update
	),
	'sync-response-delete-api-shopping-items-id.json': deleteReader(
		'DELETE /api/shopping/items/{id}',
		() => db.shoppingItems,
		shoppingService.delete
	),
	'sync-response-put-api-shopping-prefs.json': {
		apply: async (c) => {
			const { key, ...patch } = c.request.body;
			route('PUT /api/shopping/prefs', always(c));
			await shoppingService.setPref(key, patch);
		},
		rows: () => db.shoppingPrefs.toArray(),
		itemKey: (pref: any) => pref.key,
		rowKey: (pref: any) => pref.key
	}
};

function backingFoods(supplements: any[] = []): any[] {
	const foods = supplements.flatMap((s) => (s.ingredients ?? []).map((i: any) => i.food));
	return [...new Map(foods.filter(Boolean).map((f) => [f.id, f])).values()];
}

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: true });
	h.reported.length = 0;
	h.routes.clear();
	await Promise.all(db.tables.map((table) => table.clear()));
});

test('every generated fixture file has a web reader or a reason it has none', () => {
	expect(syncFixtureFiles().filter((file) => !readers[file])).toEqual([]);
	expect(Object.keys(readers).filter((file) => !syncFixtureFiles().includes(file))).toEqual([]);
});

for (const file of syncFixtureFiles()) {
	const reader = readers[file];
	if (!reader || 'skip' in reader) continue;
	const fixture: SyncFixture = loadSyncFixture(file);
	describe(file, () => {
		test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_, c) => {
			await reader.apply(c);
			expect(h.reported).toEqual([]);
			if (c.status >= 400) {
				await reader.check?.(c);
				return;
			}
			const rows = await reader.rows(c);
			const items = syncItems(fixture, c.body);
			const itemKey = reader.itemKey ?? ((item: any) => item.id);
			const rowKey = reader.rowKey ?? ((row: any) => row.id);

			expect(rows.map(rowKey).sort()).toEqual(items.map(itemKey).sort());
			expect(rows).toHaveLength(c.count);
			for (const item of items) {
				const row = rows.find((r) => rowKey(r) === itemKey(item));
				const expected = reader.expected ? reader.expected(item, c) : strip(item);
				if (expected) expect(row).toMatchObject(expected);
			}
			for (const id of c.removedIds ?? []) {
				expect(rows.map((r) => r.id)).not.toContain(id);
			}
			await reader.check?.(c);
		});
	});
}

/** Every write a web service sends through the offline queue (withOfflineFallback or enqueue). */
function queuedWebWrites(): string[] {
	const dir = resolve(__dirname, '../../src/lib/services');
	const found = new Set<string>();
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
		const source = readFileSync(resolve(dir, file), 'utf-8');
		const patterns = [
			/method:\s*'(POST|PUT|PATCH|DELETE)',\s*url:\s*[`']([^`']+)[`']/g,
			/enqueue\(\s*'(POST|PUT|PATCH|DELETE)',\s*[`']([^`']+)[`']/g
		];
		for (const pattern of patterns) {
			for (const [, method, url] of source.matchAll(pattern)) {
				found.add(`${method} ${url.replace(/\$\{[^}]+\}/g, '{}')}`);
			}
		}
	}
	return [...found].sort();
}

test('every write the web queues has a response fixture', () => {
	const operations = new Set(
		syncFixtureFiles().map((file) => loadSyncFixture(file).operation.replace(/\{\w+\}/g, '{}'))
	);
	const queued = queuedWebWrites();
	expect(queued.length).toBeGreaterThan(20);
	expect(queued.filter((operation) => !operations.has(operation))).toEqual([]);
});

describe('cross-fixture semantics', () => {
	test('the food delta feed chains its pages through nextCursor', async () => {
		const first = serverCase(FOODS, (c) => c.name === 'delta_first_page');
		const next = serverCase(FOODS, (c) => c.name === 'delta_next_page');
		const ids = serverCase(FOOD_IDS, (c) => c.name === 'ids');
		route('GET /api/foods', (opts) => {
			const after = opts.params?.query?.after;
			if (!after) return answer(first);
			if (after === first.body.nextCursor) return answer(next);
			throw new Error(`unexpected cursor ${after}`);
		});
		route('GET /api/foods/ids', () => answer(ids));
		for (const id of first.removedIds ?? []) await db.foods.put(food(id));

		await foodService.refresh();

		expect(h.reported).toEqual([]);
		expect(((await db.foods.toCollection().primaryKeys()) as string[]).sort()).toEqual(
			[...ids.body.ids].sort()
		);
	});

	test('recipe macros are whole-recipe totals, entry-embedded ones per serving', () => {
		const recipes = serverCase('sync-response-get-api-recipes.json', (c) => c.name === 'list');
		const day = serverCase('sync-response-get-api-entries.json', (c) => c.name === 'day');
		const recipeEntries = day.body.entries.filter((e: any) => e.recipeId);
		expect(recipeEntries.length).toBeGreaterThan(0);
		for (const entry of recipeEntries) {
			const whole = recipes.body.recipes.find((r: any) => r.id === entry.recipeId);
			for (const macro of ['calories', 'protein', 'carbs', 'fat', 'fiber']) {
				const drift = Math.abs(entry[macro] * whole.totalServings - whole[macro]);
				expect(drift).toBeLessThanOrEqual(0.05 * whole.totalServings + 1e-9);
			}
		}
	});

	test('meal types come back in their canonical casing', () => {
		const created = serverCase(
			'sync-response-post-api-entries.json',
			(c) => c.name === 'food_entry'
		);
		expect(created.request.body.mealType).toBe('breakfast');
		expect(created.body.entry.mealType).toBe('Breakfast');
		const day = serverCase('sync-response-get-api-entries.json', (c) => c.name === 'day');
		for (const entry of day.body.entries) {
			expect(entry.mealType).not.toMatch(/^(breakfast|lunch|dinner|snacks)$/);
		}
	});
});
