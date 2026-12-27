import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { db } from '$lib/db';
import type { DexieFood } from '$lib/db/types';
import { DELTA_KEY } from '$lib/services/food-delta';
import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
import { entryService } from '$lib/services/entry-service.svelte';
import { fastingService } from '$lib/services/fasting-service.svelte';
import { favoritesService } from '$lib/services/favorites-service.svelte';
import { foodService } from '$lib/services/food-service.svelte';
import { goalsService } from '$lib/services/goals-service.svelte';
import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
import { mealTypeService } from '$lib/services/meal-type-service.svelte';
import { preferencesService } from '$lib/services/preferences-service.svelte';
import { recipeService } from '$lib/services/recipe-service.svelte';
import { reminderService } from '$lib/services/reminder-service.svelte';
import { shoppingService } from '$lib/services/shopping-service.svelte';
import { sleepService } from '$lib/services/sleep-service.svelte';
import { supplementService } from '$lib/services/supplement-service.svelte';
import { weightService } from '$lib/services/weight-service.svelte';
import { shiftDate, today } from '$lib/utils/dates';
import { scopeOf, type ChatChangeScope, type ChatRefreshPlan } from './refresh-plan';

export const MAX_REFRESH_DAYS = 31;
export const RECENT_CACHED_DAYS = 14;
export const MAX_SCOPED_RECORDS = 25;
const MAX_CHECKLIST_DAYS = 7;

export const ChatDomain = {
	entries: 'entries',
	foods: 'foods',
	recipes: 'recipes',
	goals: 'goals',
	weight: 'weight',
	sleep: 'sleep',
	supplements: 'supplements',
	dayProperties: 'dayProperties',
	labels: 'labels',
	preferences: 'preferences',
	fasting: 'fasting',
	reminders: 'reminders',
	mealTypes: 'mealTypes',
	mealPlan: 'mealPlan',
	shopping: 'shopping'
} as const;

const safely = async (context: string, task: () => unknown): Promise<void> => {
	try {
		await task();
	} catch (error) {
		if (browser && !navigator.onLine) {
			Sentry.addBreadcrumb({
				category: 'chat',
				level: 'info',
				message: `Refresh after an assistant change failed offline: ${context}`
			});
			return;
		}
		Sentry.captureException(error, { extra: { context: `chat-data-refresh.${context}` } });
	}
};

const newestFirst = (dates: Iterable<string>): string[] =>
	[...new Set(dates)].sort().reverse().slice(0, MAX_REFRESH_DAYS);

const daysOf = (scope: ChatChangeScope, anyDay: readonly string[]): string[] =>
	newestFirst(scope.everything ? [...scope.dates, ...anyDay] : scope.dates);

async function recentCachedDays(): Promise<string[]> {
	const from = shiftDate(today(), -RECENT_CACHED_DAYS);
	return (await db.foodEntries.where('date').aboveOrEqual(from).uniqueKeys()) as string[];
}

async function cachedDaysUsing(foodIds: Iterable<string>, recipeIds: Iterable<string>) {
	const from = shiftDate(today(), -(MAX_REFRESH_DAYS - 1));
	const foods = [...foodIds];
	const recipes = [...recipeIds];
	const days = new Set<string>();
	if (foods.length > 0) {
		const rows = await db.foodEntries.where('foodId').anyOf(foods).toArray();
		for (const row of rows) if (row.date >= from) days.add(row.date);
	}
	if (recipes.length > 0) {
		const rows = await db.foodEntries.where('recipeId').anyOf(recipes).toArray();
		for (const row of rows) if (row.date >= from) days.add(row.date);
	}
	return days;
}

async function refreshScopedFoods(ids: Iterable<string>): Promise<void> {
	const local = (await db.foods.bulkGet([...ids].slice(0, MAX_SCOPED_RECORDS))).filter(
		(food): food is DexieFood => food !== undefined
	);
	for (const food of local) {
		const { data, response } = await foodService.fetchById(food.id);
		if (response.status === 404) await foodService.removeLocal([food.id]);
		else if (data) await db.foods.put(data.food as unknown as DexieFood);
	}
}

/**
 * Brings the web's cached data (the Dexie mirror, through the same services the sync layer
 * uses) in step with what the assistant changed, the narrowest refresh each domain allows
 * (docs/ai-chat.md §10). `viewedDates` stand in for "every day" when a change to entries or
 * day details names no days. Each part reports its own failure, so one failing refresh never
 * stops the others; a domain this build does not know is ignored.
 */
export async function refreshChatChanges(
	plan: ChatRefreshPlan,
	viewedDates: Iterable<string> = []
): Promise<void> {
	const entries = scopeOf(plan, ChatDomain.entries);
	const dayProperties = scopeOf(plan, ChatDomain.dayProperties);
	const foods = scopeOf(plan, ChatDomain.foods);
	const recipes = scopeOf(plan, ChatDomain.recipes);
	const labels = scopeOf(plan, ChatDomain.labels);
	const supplements = scopeOf(plan, ChatDomain.supplements);
	const checklistDays = newestFirst([today(), ...viewedDates]).slice(0, MAX_CHECKLIST_DAYS);

	const unscopedFoods = !!foods && (foods.everything || foods.ids.size === 0);
	const unscopedRecipes = !!recipes && (recipes.everything || recipes.ids.size === 0);
	const needsAnyDay =
		(!!entries && entries.everything) ||
		(!!dayProperties && dayProperties.everything) ||
		unscopedFoods ||
		unscopedRecipes;

	const anyDay: string[] = [today(), ...viewedDates];
	if (needsAnyDay) {
		await safely('recent-days', async () => anyDay.push(...(await recentCachedDays())));
	}

	const days = new Set<string>(entries ? daysOf(entries, anyDay) : []);
	if (foods || recipes) {
		await safely('days-using', async () => {
			for (const day of await cachedDaysUsing(foods?.ids ?? [], recipes?.ids ?? [])) days.add(day);
		});
		if (unscopedFoods || unscopedRecipes) for (const day of anyDay) days.add(day);
	}

	const tasks: Promise<void>[] = [];
	const run = (context: string, task: () => unknown) => tasks.push(safely(context, task));

	for (const day of newestFirst(days)) run(`entries ${day}`, () => entryService.refresh(day));
	if (dayProperties) {
		for (const day of daysOf(dayProperties, anyDay)) {
			run(`day-properties ${day}`, () => dayPropertiesService.refresh(day));
		}
	}

	if (foods || labels) {
		run('foods', async () => {
			if (unscopedFoods) await db.syncMeta.update(DELTA_KEY, { reconciledAt: 0 });
			await foodService.refresh();
			if (foods && !unscopedFoods) await refreshScopedFoods(foods.ids);
		});
		run('favorites', () => favoritesService.refresh());
	}
	if (recipes || labels) {
		run('recipes', async () => {
			await recipeService.refresh();
			if (recipes && !unscopedRecipes) {
				for (const id of [...recipes.ids].slice(0, MAX_SCOPED_RECORDS)) {
					await recipeService.refreshById(id);
				}
			}
		});
	}
	if (scopeOf(plan, ChatDomain.goals)) run('goals', () => goalsService.refresh());
	if (scopeOf(plan, ChatDomain.weight)) run('weight', () => weightService.refresh());
	if (scopeOf(plan, ChatDomain.sleep)) run('sleep', () => sleepService.refresh());
	if (supplements) {
		run('supplements', () => supplementService.refresh());
		for (const day of checklistDays) {
			run(`supplement-checklist ${day}`, () => supplementService.refreshChecklist(day));
		}
	}
	const mealTypes = scopeOf(plan, ChatDomain.mealTypes);
	if (mealTypes) run('meal-types', () => mealTypeService.refresh());
	if (scopeOf(plan, ChatDomain.preferences) || mealTypes) {
		run('preferences', () => preferencesService.refresh());
	}
	if (scopeOf(plan, ChatDomain.fasting)) run('fasting', () => fastingService.refresh());
	if (scopeOf(plan, ChatDomain.reminders)) run('reminders', () => reminderService.refresh());

	const mealPlan = scopeOf(plan, ChatDomain.mealPlan);
	if (mealPlan) {
		const dates = [...mealPlan.dates].sort();
		run('meal-plan', () =>
			mealPlan.everything || dates.length === 0
				? mealPlanService.refreshLoaded()
				: mealPlanService.refresh(dates[0], dates[dates.length - 1])
		);
	}
	if (scopeOf(plan, ChatDomain.shopping)) run('shopping', () => shoppingService.refresh());

	await Promise.all(tasks);
}
