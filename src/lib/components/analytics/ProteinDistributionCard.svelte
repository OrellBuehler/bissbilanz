<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import {
		computeProteinDistribution,
		proteinPerMealThreshold
	} from '$lib/analytics/protein-distribution';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { formatGrams } from '$lib/utils/number';
	import { scoreBand, scoreTone, SCORE_GOOD_FROM } from '$lib/components/insights/ledger-insights';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		mealType: string;
		protein: number;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	// The per-meal bar scales with body weight (~0.4 g/kg); the latest logged
	// weight stands in for it, falling back to a flat 20 g.
	const latestWeight = useLiveQuery(() => weightService.latest(), undefined);
	const threshold = $derived(proteinPerMealThreshold(latestWeight.value?.weightKg ?? null));

	const result = $derived.by(() => {
		if (nutrientEntries.length === 0) return null;
		return computeProteinDistribution(nutrientEntries, threshold);
	});

	const score = $derived(Math.round(Math.min(100, Math.max(0, result?.score ?? 0))));
	// Same verdicts and bands as the mobile apps.
	const statusLabel = $derived(
		{
			good: m.ledger_insights_distribution_even,
			fair: m.ledger_insights_distribution_mixed,
			poor: m.ledger_insights_distribution_uneven
		}[scoreBand(score)]()
	);

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate(
			'protein-distribution',
			result?.confidence ?? 'insufficient',
			result?.sampleSize ?? 0
		)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_protein_dist()}
	headline={m.analytics_protein_dist_headline({ score: score.toString() })}
	figure={result ? score.toString() : undefined}
	figureLabel={m.ledger_insights_score_label()}
	status={result ? statusLabel : undefined}
	statusTone={scoreTone(score)}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<ScaleBar
				marker={score / 100}
				band={[SCORE_GOOD_FROM / 100, 1]}
				ticks={[
					{ at: 0, label: '0' },
					{ at: 0.5, label: '50' },
					{ at: 1, label: '100' }
				]}
				label={m.ledger_insights_score_scale({ value: score })}
			/>
			<div class="flex flex-col">
				<LedgerRow
					label={m.analytics_protein_dist_avg()}
					value="{formatGrams(result.avgPerMeal)} g"
					density="dense"
				/>
				<LedgerRow
					label={m.ledger_insights_meals_below({
						threshold: Math.round(result.threshold).toString()
					})}
					value="{result.mealsBelowThreshold}/{result.totalMeals}"
					density="dense"
				/>
			</div>
			<p class="type-label text-ink-secondary">
				{m.analytics_protein_dist_target({ threshold: Math.round(result.threshold).toString() })}
			</p>
		{/if}
	{/snippet}
</InsightCard>
