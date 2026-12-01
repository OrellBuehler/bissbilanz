<script lang="ts">
	import { browser } from '$app/env';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import FoodPickRow from '$lib/components/foods/FoodPickRow.svelte';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import { api } from '$lib/api/client';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { getCurrentMealByTime } from '$lib/utils/meals';
	import { today } from '$lib/utils/dates';
	import { dayLabel } from '$lib/components/shared/day-label';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as Sentry from '@sentry/sveltekit';

	type RecentFood = components['schemas']['FoodRecent'];

	let foods = $state<RecentFood[]>([]);
	let loading = $state(true);
	let loggingId = $state<string | null>(null);

	async function refresh() {
		loading = true;
		try {
			const { data } = await api.GET('/api/foods/recent');
			foods = data?.foods ?? [];
		} catch (err) {
			foods = [];
			if (browser && navigator.onLine) {
				Sentry.captureException(err);
				toast.error(m.error_generic());
			}
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (browser) refresh();
	});

	// The same one-tap logging the favorites grid does: today, the meal the
	// clock says, and the amount the food was last logged with.
	async function logAgain(food: RecentFood) {
		loggingId = food.id;
		const meal = getCurrentMealByTime();
		try {
			await entryService.create({
				foodId: food.id,
				mealType: meal,
				servings: food.lastServings || 1,
				date: today()
			});
			toast.success(m.foods_recent_logged_toast({ name: food.name, meal: mealLabel(meal) }));
		} catch (err) {
			Sentry.captureException(err, { extra: { foodId: food.id } });
			toast.error(m.foods_recent_log_failed());
		} finally {
			loggingId = null;
		}
	}

	const lastLoggedLabel = (iso: string | null) =>
		iso ? m.foods_recent_last_logged({ date: dayLabel(iso.slice(0, 10)) }) : '';
</script>

<!-- Recently logged: picker rows; the accent "+" logs the food again with its last amount. -->
<div class="flex max-w-[44rem] flex-col gap-[22px]">
	<ScreenHeader
		title={m.foods_recent_title()}
		backHref="/foods"
		backLabel={m.foods_duplicates_back()}
	/>
	<p class="type-label text-ink-secondary">{m.foods_recent_description()}</p>

	{#if loading}
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else if foods.length === 0}
		<EmptyState title={m.foods_recent_empty()} />
	{:else}
		<ul class="flex flex-col">
			{#each foods as food (food.id)}
				<li>
					<FoodPickRow
						name={food.name}
						calories={food.calories}
						href="/foods/{food.id}"
						onAdd={() => logAgain(food)}
						addLabel="{m.foods_recent_log_again()}: {food.name}"
						busy={loggingId === food.id}
					>
						{#snippet detail()}
							{#if food.brand}{food.brand} ·
							{/if}<MonoText
								text="{lastLoggedLabel(food.lastUsedAt)}{food.lastUsedAt
									? ' · '
									: ''}{m.foods_recent_log_count({ count: food.logCount })}"
							/>
						{/snippet}
					</FoodPickRow>
				</li>
			{/each}
		</ul>
	{/if}
</div>
