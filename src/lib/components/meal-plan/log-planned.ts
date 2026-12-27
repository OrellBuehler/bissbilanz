import { toast } from 'svelte-sonner';
import { plannedEntry } from '$lib/meal-plan/plan';
import { entryService } from '$lib/services/entry-service.svelte';
import { openLogFood } from '$lib/stores/log-food.svelte';
import { currentTime24h, timeToIsoString } from '$lib/utils/dates';
import { mealLabel } from '$lib/utils/meal-label';
import type { DexiePlannedMeal } from '$lib/db/types';
import * as m from '$lib/paraglide/messages';

/**
 * Puts a planned meal into the diary. A keyword has no calories to log, so it
 * opens quick entry for the user to give them.
 */
export async function logPlannedMeal(meal: DexiePlannedMeal): Promise<void> {
	const entry = plannedEntry(meal);
	if (!entry) {
		openLogFood({
			date: meal.date,
			mealType: meal.mealType,
			quick: true,
			quickName: meal.quickName,
			plannedMealId: meal.id
		});
		return;
	}
	const result = await entryService.create({
		...entry,
		eatenAt: timeToIsoString(currentTime24h(), meal.date) ?? undefined
	});
	if (result.status === 'error') return;
	toast.info(m.favorites_logged_toast({ name: meal.name, meal: mealLabel(meal.mealType) }), {
		action: {
			label: m.favorites_undo(),
			onClick: async () => {
				for (const logged of await entryService.entriesOfPlannedMeal(meal.id)) {
					await entryService.delete(logged.id);
				}
			}
		},
		duration: 5000
	});
}
