<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { onMount } from 'svelte';
	import { formatKcal } from '$lib/utils/number';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';

	type TopFood = {
		foodId: string | null;
		recipeId: string | null;
		foodName: string;
		count: number;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	};

	let foods: TopFood[] = $state([]);
	let loading = $state(true);

	const loadTopFoods = async () => {
		try {
			const result = await statsService.getTopFoods(7, 3);
			if (result) {
				foods = result.data;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'load top foods widget' } });
		} finally {
			loading = false;
		}
	};

	onMount(() => {
		loadTopFoods();
	});
</script>

<!-- The foods logged most often this week: one ledger row each, how often and the calories. -->
<DashboardCard title={m.insights_top_foods()} contentClass="pt-0">
	{#snippet headerRight()}
		<SectionAction label={m.insights_see_more()} href="/insights">
			{m.insights_see_more()}
		</SectionAction>
	{/snippet}
	{#if loading}
		<p class="type-label flex min-h-10 items-center text-ink-secondary">{m.add_food_loading()}</p>
	{:else if foods.length === 0}
		<p class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary">
			{m.insights_no_data()}
		</p>
	{:else}
		<ol class="flex flex-col">
			{#each foods as food, i (food.foodId ?? food.recipeId ?? food.foodName)}
				<li>
					<LedgerRow
						label={food.foodName}
						value="{formatKcal(food.calories)} {m.ledger_kcal()}"
						href={food.foodId
							? `/foods/${food.foodId}`
							: food.recipeId
								? `/recipes/${food.recipeId}`
								: undefined}
					>
						{#snippet leading()}
							<span class="type-row-value w-4 shrink-0 text-ink-tertiary">{i + 1}</span>
						{/snippet}
						{#snippet labelContent()}
							<span class="type-body-dense min-w-0 text-ink">
								<span class="break-words">{food.foodName}</span>
								<span class="type-label num ml-0.5 text-ink-secondary">{food.count}×</span>
							</span>
						{/snippet}
					</LedgerRow>
				</li>
			{/each}
		</ol>
	{/if}
</DashboardCard>
