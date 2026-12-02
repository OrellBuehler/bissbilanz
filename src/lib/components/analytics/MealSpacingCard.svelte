<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import HourHistogram from '$lib/components/insights/HourHistogram.svelte';
	import { clockFromMinutes } from '$lib/components/insights/ledger-insights';
	import { extractMealTimingPatterns } from '$lib/analytics/meal-timing';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import * as m from '$lib/paraglide/messages';
	import type { MealEntry } from './types';

	type Props = {
		mealTimingData: MealEntry[];
		loading: boolean;
	};

	let { mealTimingData, loading }: Props = $props();

	const analysis = $derived.by(() => {
		if (mealTimingData.length === 0) return null;
		return extractMealTimingPatterns(mealTimingData, deviceTimeZone());
	});

	const hourlyData = $derived.by(() => {
		const a = analysis;
		if (!a) return [];
		const max = Math.max(...a.hourlyDistribution, 1);
		return a.hourlyDistribution.map((count, hour) => ({
			hour,
			count,
			isPeak: count >= max * 0.7
		}));
	});

	const peakHours = $derived(hourlyData.filter((h) => h.isPeak && h.count > 0));

	// The busiest hour is the one with the most meals; the earliest wins a tie.
	const busiest = $derived(
		peakHours.reduce<(typeof peakHours)[number] | null>(
			(best, h) => (best === null || h.count > best.count ? h : best),
			null
		)
	);

	const hourLabel = (hour: number) => clockFromMinutes(hour * 60);
	const mealsText = (count: number) =>
		count === 1 ? m.ledger_insights_spacing_meal_one() : m.ledger_insights_spacing_meals({ count });

	const sampleSize = $derived.by(() => analysis?.dailyWindows.length ?? 0);
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));
	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(cardEstimate('meal-spacing', confidence, sampleSize));
</script>

<InsightCard
	{loading}
	title={m.analytics_meal_spacing()}
	headline={m.analytics_meal_spacing_headline()}
	figure={busiest ? hourLabel(busiest.hour) : undefined}
	figureLabel={m.ledger_insights_spacing_label()}
	{...estimate}
	{sampleSize}
>
	{#snippet children()}
		{#if analysis && peakHours.length > 0}
			<HourHistogram
				counts={analysis.hourlyDistribution}
				highlight={(hour) => hourlyData[hour]?.isPeak ?? false}
				label={m.ledger_insights_spacing_chart({
					hours: peakHours.map((h) => hourLabel(h.hour)).join(', ')
				})}
			/>
			<p class="type-label text-ink-secondary">{m.analytics_peak_times()}</p>
			<div class="flex flex-col">
				{#each peakHours as h (h.hour)}
					<LedgerRow value={mealsText(h.count)} density="dense">
						{#snippet labelContent()}
							<span class="type-row-value-large text-ink">{hourLabel(h.hour)}</span>
						{/snippet}
					</LedgerRow>
				{/each}
			</div>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
