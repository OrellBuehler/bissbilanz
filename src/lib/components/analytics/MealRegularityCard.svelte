<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import LedgerRow, { type LedgerRowTone } from '$lib/components/ledger/LedgerRow.svelte';
	import {
		clockFromMinutes,
		scoreBand,
		scoreTone,
		SCORE_GOOD_FROM
	} from '$lib/components/insights/ledger-insights';
	import { computeMealRegularity } from '$lib/analytics/meal-regularity';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as m from '$lib/paraglide/messages';
	import type { MealEntry } from './types';

	let {
		mealEntries,
		loading
	}: {
		mealEntries: MealEntry[];
		loading: boolean;
	} = $props();

	const result = $derived.by(() => {
		if (mealEntries.length === 0) return null;
		return computeMealRegularity(mealEntries, deviceTimeZone());
	});

	const regularityLabel = (r: 'high' | 'medium' | 'low') => {
		if (r === 'high') return m.analytics_regularity_high();
		if (r === 'medium') return m.analytics_regularity_medium();
		return m.analytics_regularity_low();
	};

	// A meal's average time stays secondary; an irregular one is flagged.
	const regularityTone = (r: 'high' | 'medium' | 'low'): LedgerRowTone =>
		r === 'low' ? 'warning' : 'secondary';

	// The overall score's verdict and bands, as the mobile apps draw them.
	const score = $derived(Math.round(Math.min(100, Math.max(0, result?.overallScore ?? 0))));
	const statusLabel = $derived(
		regularityLabel(({ good: 'high', fair: 'medium', poor: 'low' } as const)[scoreBand(score)])
	);

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('meal-regularity', result?.confidence ?? 'insufficient', result?.sampleSize ?? 0)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_regularity()}
	headline={m.analytics_regularity_headline({ score: score.toString() })}
	figure={result ? score.toString() : undefined}
	figureLabel={m.ledger_insights_regularity_label()}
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
			{#if result.meals.length > 0}
				<div class="flex flex-col">
					{#each result.meals as meal (meal.mealType)}
						<LedgerRow
							label={mealLabel(meal.mealType)}
							suffix={regularityLabel(meal.regularity)}
							value={clockFromMinutes(meal.avgMinute)}
							valueTone={regularityTone(meal.regularity)}
							density="dense"
						/>
					{/each}
				</div>
			{/if}
		{/if}
	{/snippet}
</InsightCard>
