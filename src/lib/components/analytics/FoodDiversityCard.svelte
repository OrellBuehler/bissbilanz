<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import InkBars from '$lib/components/insights/InkBars.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { shortDateTick } from '$lib/components/charts/ledger-chart';
	import { computeFoodDiversity } from '$lib/analytics/food-diversity';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	type DiversityEntry = {
		date: string;
		foodId: string | null;
		recipeId: string | null;
		foodName: string;
	};

	let {
		diversityData,
		loading
	}: {
		diversityData: DiversityEntry[];
		loading: boolean;
	} = $props();

	const result = $derived.by(() => {
		if (diversityData.length === 0) return null;
		return computeFoodDiversity(diversityData);
	});

	const trendLabel = $derived.by(() => {
		const t = result?.trend;
		if (t === 'increasing') return m.analytics_diversity_trend_increasing();
		if (t === 'decreasing') return m.analytics_diversity_trend_decreasing();
		return m.analytics_diversity_trend_stable();
	});

	const trendTone = $derived.by((): SectionStatusTone => {
		const t = result?.trend;
		if (t === 'increasing') return 'positive';
		if (t === 'decreasing') return 'warning';
		return 'secondary';
	});

	const recentWeeks = $derived(result?.weeklyData.slice(-12) ?? []);

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate(
			'food-diversity',
			result?.confidence ?? 'insufficient',
			result?.weeklyData.length ?? 0,
			(count) => m.ledger_insights_rough_weeks({ count })
		)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_diversity()}
	headline={m.analytics_diversity_headline({
		count: Math.round(result?.avgUniqueFoodsPerWeek ?? 0).toString()
	})}
	figure={result ? Math.round(result.avgUniqueFoodsPerWeek).toString() : undefined}
	figureLabel={m.ledger_insights_diversity_label()}
	status={result ? trendLabel : undefined}
	statusTone={trendTone}
	{...estimate}
	sampleSize={result?.weeklyData.length ?? 0}
	sampleUnit="weeks"
>
	{#snippet children()}
		{#if result}
			{#if recentWeeks.length > 0}
				<InkBars
					label={m.ledger_insights_diversity_chart({ weeks: recentWeeks.length })}
					bars={recentWeeks.map((week) => ({
						key: week.weekStart,
						value: week.uniqueCount,
						title: `${shortDateTick(week.weekStart)}: ${week.uniqueCount}`
					}))}
					ticks={recentWeeks.length > 1
						? [
								{ at: 0, label: shortDateTick(recentWeeks[0].weekStart) },
								{ at: 1, label: shortDateTick(recentWeeks[recentWeeks.length - 1].weekStart) }
							]
						: [{ at: 0, label: shortDateTick(recentWeeks[0].weekStart) }]}
				/>
			{/if}
			<div class="flex flex-col">
				<LedgerRow
					label={m.analytics_diversity_current()}
					value={result.currentWeekUnique}
					density="dense"
				/>
			</div>
		{/if}
	{/snippet}
</InsightCard>
