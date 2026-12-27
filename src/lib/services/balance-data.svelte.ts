import * as Sentry from '@sentry/sveltekit';
import { untrack } from 'svelte';
import type { PlannedMeal } from '$lib/meal-plan/types';
import { foodService } from './food-service.svelte';
import { recipeService } from './recipe-service.svelte';
import { loadShoppingData, type ShoppingData } from './shopping-data';

/**
 * The foods and recipes behind a week's meals. `data` is only there while it belongs to
 * the week and meals asked about, so nothing is counted with another week's foods.
 */
export function useBalanceData(week: () => string, meals: () => PlannedMeal[]) {
	let loaded = $state.raw<{ key: string; data: ShoppingData } | null>(null);
	let failedKey = $state<string | null>(null);
	// Raised once foods and recipes are up to date, to count edits made elsewhere.
	let refreshed = $state(0);
	const key = $derived(
		`${week()}:${meals()
			.map((meal) => `${meal.foodId ?? ''}|${meal.recipeId ?? ''}`)
			.join()}`
	);

	$effect(() => {
		void Promise.all([foodService.refresh(), recipeService.refresh()])
			.then(() => (refreshed += 1))
			.catch((err) => Sentry.captureException(err, { extra: { context: 'balance-data' } }));
	});

	let loads = 0;
	$effect(() => {
		const wanted = key;
		void refreshed;
		const run = ++loads;
		void untrack(() => loadShoppingData(meals(), { missingOnly: true }))
			.then((data) => {
				if (run === loads) loaded = { key: wanted, data };
			})
			.catch((err) => {
				Sentry.captureException(err, { extra: { context: 'balance-data' } });
				if (run === loads) failedKey = wanted;
			});
	});

	return {
		get data() {
			return loaded?.key === key ? loaded.data : null;
		},
		get failed() {
			return failedKey === key;
		}
	};
}
