<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { computeCalorieCycling } from '$lib/analytics/calorie-patterns';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const dailyAggregates = $derived.by(() => {
		const byDate = new Map<string, { date: string; calories: number }>();
		for (const entry of nutrientEntries) {
			if (!byDate.has(entry.date)) byDate.set(entry.date, { date: entry.date, calories: 0 });
			byDate.get(entry.date)!.calories += entry.calories;
		}
		return [...byDate.values()];
	});

	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeCalorieCycling(dailyAggregates);
	});

	const patternLabel = $derived.by(() => {
		const p = result?.pattern;
		if (p === 'consistent') return m.analytics_cycling_consistent();
		if (p === 'moderate') return m.analytics_cycling_moderate();
		return m.analytics_cycling_high_variance();
	});

	const patternTone = $derived.by((): SectionStatusTone => {
		const p = result?.pattern;
		if (p === 'consistent') return 'positive';
		if (p === 'moderate') return 'secondary';
		return 'warning';
	});

	// computeCalorieCycling calls a CV under 15% consistent and under 30% moderate; the
	// scale runs to twice the upper threshold so a high-variance day-to-day CV still fits.
	const CONSISTENT_BELOW = 15;
	const MODERATE_BELOW = 30;
	const SCALE_MAX = MODERATE_BELOW * 2;
	const position = (cv: number) => cv / SCALE_MAX;
	const cvPct = $derived(Math.round(result?.cv ?? 0));

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('calorie-cycling', result?.confidence ?? 'insufficient', result?.sampleSize ?? 0)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_cycling()}
	headline={m.analytics_cycling_headline({ pattern: patternLabel })}
	figure={result ? `${cvPct}%` : undefined}
	figureLabel={m.ledger_insights_cycling_label()}
	status={result ? patternLabel : undefined}
	statusTone={patternTone}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<ScaleBar
				marker={position(result.cv)}
				band={[0, position(CONSISTENT_BELOW)]}
				ticks={[
					{ at: 0, label: '0%' },
					{ at: position(CONSISTENT_BELOW), label: `${CONSISTENT_BELOW}%` },
					{ at: position(MODERATE_BELOW), label: `${MODERATE_BELOW}%` },
					{ at: 1, label: `${SCALE_MAX}%` }
				]}
				label={m.ledger_insights_cycling_scale({
					value: cvPct,
					max: SCALE_MAX,
					limit: CONSISTENT_BELOW
				})}
			/>
			<div class="flex flex-col">
				<LedgerRow
					label={m.analytics_cycling_high_days()}
					value={result.highDays}
					density="dense"
				/>
				<LedgerRow label={m.analytics_cycling_low_days()} value={result.lowDays} density="dense" />
			</div>
		{/if}
	{/snippet}
</InsightCard>
