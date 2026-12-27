import { liveQuery } from 'dexie';
import { browser } from '$app/env';
import { db } from '$lib/db';
import { api } from '$lib/api/client';
import { copyWeek } from '$lib/meal-plan/plan';
import type { PlannedMealDraft } from '$lib/meal-plan/types';
import { shiftDate } from '$lib/utils/dates';
import { refreshTable, withOfflineFallback } from './base';
import type { components } from '$lib/api/generated/schema';
import type { DexiePlannedMeal } from '$lib/db/types';

export type PlannedMealPatch = components['schemas']['PlannedMealUpdate'];

/** How many of the ranges shown lately are reloaded when the plan changed elsewhere. */
const MAX_LOADED_RANGES = 4;
let loaded: string[] = [];

const byCreation = (a: DexiePlannedMeal, b: DexiePlannedMeal) =>
	a.date.localeCompare(b.date) ||
	a.createdAt.localeCompare(b.createdAt) ||
	a.id.localeCompare(b.id);

/** The cached meals of a range; one with a cached entry counts as logged. */
async function between(from: string, to: string): Promise<DexiePlannedMeal[]> {
	const meals = await db.plannedMeals.where('date').between(from, to, true, true).toArray();
	const entries = await db.foodEntries
		.where('plannedMealId')
		.anyOf(meals.map((meal) => meal.id))
		.toArray();
	const logged = new Set(entries.map((entry) => entry.plannedMealId));
	return meals
		.map((meal) => (logged.has(meal.id) ? { ...meal, logged: true } : meal))
		.sort(byCreation);
}

function planned(from: string, to: string) {
	return liveQuery(() => between(from, to));
}

async function refresh(from: string, to: string): Promise<void> {
	if (!browser) return;
	const range = `${from}|${to}`;
	loaded = [...loaded.filter((other) => other !== range), range].slice(-MAX_LOADED_RANGES);
	await refreshTable<DexiePlannedMeal>({
		table: db.plannedMeals,
		syncTableName: 'plannedMeals',
		fetchServer: async () => {
			const { data } = await api.GET('/api/meal-plan', { params: { query: { from, to } } });
			return data?.meals;
		},
		keepLocalRow: (meal) => meal.date >= from && meal.date <= to
	});
}

async function refreshLoaded(): Promise<void> {
	await Promise.all(
		loaded.map((range) => {
			const [from, to] = range.split('|');
			return refresh(from, to);
		})
	);
}

/** What a meal shows of its food, recipe or keyword, per serving, as the server sends it. */
async function describe(source: PlannedMealDraft) {
	const food = source.foodId ? await db.foods.get(source.foodId) : undefined;
	const recipe = source.recipeId ? await db.recipes.get(source.recipeId) : undefined;
	const per = recipe?.totalServings ? 1 / recipe.totalServings : 1;
	const of = (value: number | null | undefined) =>
		value === null || value === undefined ? null : value * per;
	const item = food ?? recipe;
	const value = (quick: number | null | undefined, own: number | null | undefined) =>
		source.quickName ? (quick ?? null) : of(own);
	return {
		name: source.quickName ?? item?.name ?? '',
		brand: food?.brand ?? null,
		calories: value(source.quickCalories, item?.calories),
		protein: value(source.quickProtein, item?.protein),
		carbs: value(source.quickCarbs, item?.carbs),
		fat: value(source.quickFat, item?.fat),
		fiber: value(source.quickFiber, item?.fiber),
		servingSize: food?.servingSize ?? null,
		servingUnit: (food?.servingUnit ?? null) as DexiePlannedMeal['servingUnit'],
		recipeServings: recipe?.totalServings ?? null,
		imageUrl: item?.imageUrl ?? null,
		rating: item?.rating ?? null
	};
}

async function create(draft: PlannedMealDraft, createdAt = new Date().toISOString()) {
	const meal: DexiePlannedMeal = {
		...draft,
		...(await describe(draft)),
		logged: false,
		createdAt,
		updatedAt: createdAt
	};
	await db.plannedMeals.put(meal);

	return withOfflineFallback(() => api.POST('/api/meal-plan', { body: draft }), {
		onSuccess: async (data) => {
			if (data?.meal) await db.plannedMeals.put(data.meal);
		},
		revert: async () => {
			await db.plannedMeals.delete(draft.id);
			await refresh(draft.date, draft.date);
		},
		method: 'POST',
		url: '/api/meal-plan',
		body: draft,
		affectedTable: 'plannedMeals',
		affectedId: draft.id
	});
}

const NO_QUICK = {
	quickName: null,
	quickCalories: null,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null
};

/** As on the server, a keyword meal stays the same dish when only its text changes. */
function swapsDish(meal: DexiePlannedMeal, patch: PlannedMealPatch): boolean {
	if (patch.foodId) return patch.foodId !== meal.foodId;
	if (patch.recipeId) return patch.recipeId !== meal.recipeId;
	return !!patch.quickName && (meal.foodId !== null || meal.recipeId !== null);
}

/** A new source replaces the old one, as on the server. */
function applyPatch(meal: DexiePlannedMeal, patch: PlannedMealPatch): DexiePlannedMeal {
	const cleared = patch.foodId
		? { ...NO_QUICK, recipeId: null }
		: patch.recipeId
			? { ...NO_QUICK, foodId: null }
			: patch.quickName
				? { foodId: null, recipeId: null }
				: {};
	const unlinked = swapsDish(meal, patch) ? { leftoverOfId: null, cookedServings: null } : {};
	return { ...meal, ...cleared, ...unlinked, ...patch } as DexiePlannedMeal;
}

async function update(id: string, patch: PlannedMealPatch) {
	const existing = await db.plannedMeals.get(id);
	const swapped = !!existing && swapsDish(existing, patch);
	if (existing) {
		const next = applyPatch(existing, patch);
		const described =
			patch.foodId || patch.recipeId || Object.keys(patch).some((key) => key.startsWith('quick'));
		await db.plannedMeals.put({
			...next,
			...(described ? await describe(next) : {}),
			updatedAt: new Date().toISOString()
		});
	}
	if (swapped) {
		await db.plannedMeals
			.filter((other) => other.leftoverOfId === id)
			.modify({ leftoverOfId: null });
	}

	return withOfflineFallback(
		() => api.PATCH('/api/meal-plan/{id}', { params: { path: { id } }, body: patch }),
		{
			onSuccess: async (data) => {
				if (data?.meal) await db.plannedMeals.put(data.meal);
			},
			revert: () => {
				const date = existing?.date ?? patch.date;
				return date ? refresh(date, swapped ? shiftDate(date, 7) : date) : refreshLoaded();
			},
			method: 'PATCH',
			url: `/api/meal-plan/${id}`,
			body: patch,
			affectedTable: 'plannedMeals',
			affectedId: id
		}
	);
}

export type RemovedMeal = { meal: DexiePlannedMeal; leftoverIds: string[] };

async function remove(id: string): Promise<RemovedMeal | null> {
	const meal = await db.plannedMeals.get(id);
	const leftovers = db.plannedMeals.filter((other) => other.leftoverOfId === id);
	const leftoverIds = (await leftovers.primaryKeys()) as string[];
	await db.plannedMeals.delete(id);
	await leftovers.modify({ leftoverOfId: null });

	await withOfflineFallback(() => api.DELETE('/api/meal-plan/{id}', { params: { path: { id } } }), {
		revert: () => (meal ? refresh(meal.date, shiftDate(meal.date, 7)) : refreshLoaded()),
		method: 'DELETE',
		url: `/api/meal-plan/${id}`,
		body: {},
		affectedTable: 'plannedMeals',
		affectedId: id
	});
	return meal ? { meal, leftoverIds } : null;
}

export function draftOf(meal: PlannedMealDraft): PlannedMealDraft {
	return {
		id: meal.id,
		date: meal.date,
		mealType: meal.mealType,
		foodId: meal.foodId,
		recipeId: meal.recipeId,
		servings: meal.servings,
		people: meal.people,
		cookedServings: meal.cookedServings,
		leftoverOfId: meal.leftoverOfId,
		quickName: meal.quickName,
		quickCalories: meal.quickCalories,
		quickProtein: meal.quickProtein,
		quickCarbs: meal.quickCarbs,
		quickFat: meal.quickFat,
		quickFiber: meal.quickFiber
	};
}

async function restore({ meal, leftoverIds }: RemovedMeal): Promise<void> {
	await create(draftOf(meal), meal.createdAt);
	for (const id of leftoverIds) await update(id, { leftoverOfId: meal.id });
}

/** Fills the empty slots of the week of `to` from the week of `from`; returns how many meals. */
async function copy(from: string, to: string): Promise<number> {
	const meals = await db.plannedMeals.toArray();
	const drafts = copyWeek(
		meals.sort(byCreation),
		from,
		to,
		meals.map(() => crypto.randomUUID())
	);
	// A meal that is eaten as leftovers needs the one that cooks it to exist first.
	const ordered = drafts.sort((a, b) => Number(!!a.leftoverOfId) - Number(!!b.leftoverOfId));
	const start = Date.now();
	let copied = 0;
	for (const [index, draft] of ordered.entries()) {
		const result = await create(draft, new Date(start + index).toISOString());
		if (result.status !== 'error') copied += 1;
	}
	return copied;
}

export const mealPlanService = {
	planned,
	between,
	refresh,
	refreshLoaded,
	create,
	update,
	delete: remove,
	restore,
	copy
};
