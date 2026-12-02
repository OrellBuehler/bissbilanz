<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { computeTEF } from '$lib/analytics/food-quality';
	import * as m from '$lib/paraglide/messages';
	import { formatNumber } from '$lib/utils/number';

	type NutrientEntry = {
		date: string;
		protein: number;
		carbs: number;
		fat: number;
		calories: number;
		alcohol?: number | null;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const dailyAggregates = $derived.by(() => {
		const byDate = new Map<
			string,
			{
				date: string;
				protein: number;
				carbs: number;
				fat: number;
				calories: number;
				alcohol: number;
			}
		>();
		for (const entry of nutrientEntries) {
			if (!byDate.has(entry.date)) {
				byDate.set(entry.date, {
					date: entry.date,
					protein: 0,
					carbs: 0,
					fat: 0,
					calories: 0,
					alcohol: 0
				});
			}
			const day = byDate.get(entry.date)!;
			day.protein += entry.protein;
			day.carbs += entry.carbs;
			day.fat += entry.fat;
			day.calories += entry.calories;
			day.alcohol += entry.alcohol ?? 0;
		}
		return [...byDate.values()];
	});

	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeTEF(dailyAggregates);
	});

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('tef', result?.confidence ?? 'insufficient', result?.sampleSize ?? 0)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_tef()}
	headline={m.analytics_tef_headline({ kcal: Math.round(result?.avgDailyTEF ?? 0).toString() })}
	figure={result ? Math.round(result.avgDailyTEF).toString() : undefined}
	figureLabel={m.ledger_insights_tef_label()}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<div class="flex flex-col">
				<LedgerRow
					label={m.ledger_insights_tef_share()}
					value="{formatNumber(Math.round(result.avgTEFPercent * 10) / 10, 1)}%"
					density="dense"
				/>
			</div>
		{/if}
	{/snippet}
</InsightCard>
