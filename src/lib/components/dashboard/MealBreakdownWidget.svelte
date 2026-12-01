<script lang="ts" module>
	/**
	 * Meals have no colour of their own: they are told apart by steps of ink, the
	 * first solid, each further one lighter (same steps as the mobile apps).
	 */
	const INK_STEPS = [100, 62, 36, 18];

	export const inkShade = (index: number): string => {
		const pct = INK_STEPS[index] ?? Math.max(8, 18 - 3 * (index - 3));
		return pct === 100 ? 'var(--ink)' : `color-mix(in srgb, var(--ink) ${pct}%, var(--ground))`;
	};
</script>

<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { mealLabel } from '$lib/utils/meal-label';
	import { orderMealTypes } from '$lib/utils/meals';
	import { formatKcal } from '$lib/utils/number';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';

	type MealData = {
		mealType: string;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	};

	let { date }: { date: string } = $props();

	let data: MealData[] = $state([]);
	let loading = $state(true);

	const fetchData = async (d: string) => {
		loading = true;
		try {
			const result = await statsService.getMealBreakdown({ date: d });
			if (result) {
				data = result.data;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { date: d } });
			data = [];
		} finally {
			loading = false;
		}
	};

	$effect(() => {
		fetchData(date);
	});

	// In the order of the day, each meal with its calories, share and ink step.
	const meals = $derived.by(() => {
		const withCalories = data.filter((d) => Number.isFinite(d.calories) && d.calories > 0);
		const total = withCalories.reduce((sum, d) => sum + d.calories, 0);
		const order = orderMealTypes(withCalories.map((d) => d.mealType)).filter((mealType) =>
			withCalories.some((d) => d.mealType === mealType)
		);
		return order.map((mealType, index) => {
			const calories = withCalories
				.filter((d) => d.mealType === mealType)
				.reduce((sum, d) => sum + d.calories, 0);
			return {
				mealType,
				calories,
				share: total > 0 ? Math.round((calories / total) * 100) : 0,
				color: inkShade(index)
			};
		});
	});

	const description = $derived(
		meals
			.map((meal) => m.ledger_day_meal_share({ meal: mealLabel(meal.mealType), share: meal.share }))
			.join(', ')
	);
</script>

<!-- The day's calories by meal: a split bar in steps of ink, then one row per meal. -->
<DashboardCard title={m.insights_meal_distribution()} contentClass="pt-0">
	{#snippet headerRight()}
		<SectionAction label={m.insights_see_more()} href="/insights">
			{m.insights_see_more()}
		</SectionAction>
	{/snippet}
	{#if loading}
		<p class="type-label flex min-h-10 items-center text-ink-secondary">{m.add_food_loading()}</p>
	{:else if meals.length > 0}
		<div class="pt-3.5 pb-1.5">
			<MacroSplitBar
				label={description}
				segments={meals.map((meal) => ({ share: meal.calories, color: meal.color }))}
			/>
		</div>
		{#each meals as meal (meal.mealType)}
			<LedgerRow
				label={mealLabel(meal.mealType)}
				value="{formatKcal(meal.calories)} · {meal.share}%"
				density="dense"
			>
				{#snippet leading()}
					<span
						class="size-2.5 shrink-0 rounded-[2px] border border-hairline"
						style:background-color={meal.color}
						aria-hidden="true"
					></span>
				{/snippet}
			</LedgerRow>
		{/each}
	{:else}
		<p class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary">
			{m.insights_no_data()}
		</p>
	{/if}
</DashboardCard>
