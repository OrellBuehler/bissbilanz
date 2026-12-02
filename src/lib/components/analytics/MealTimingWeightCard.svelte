<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import CorrelationScale from '$lib/components/insights/CorrelationScale.svelte';
	import DayWindowBar from '$lib/components/insights/DayWindowBar.svelte';
	import {
		signed,
		correlationStrength,
		correlationTone,
		minutesFromClock
	} from '$lib/components/insights/ledger-insights';
	import { extractMealTimingPatterns } from '$lib/analytics/meal-timing';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { pearsonCorrelation, getConfidenceLevel } from '$lib/analytics/correlation';
	import { shiftDate } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint, MealEntry } from './types';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		weightFoodData: WeightFoodPoint[];
		mealTimingData: MealEntry[];
		loading: boolean;
	};

	let { weightFoodData, mealTimingData, loading }: Props = $props();

	const timingAnalysis = $derived.by(() => {
		if (mealTimingData.length === 0) return null;
		return extractMealTimingPatterns(mealTimingData, deviceTimeZone());
	});

	const avgWindowHours = $derived.by(() => {
		const analysis = timingAnalysis;
		if (!analysis) return 0;
		return Math.round(analysis.avgWindowMinutes / 60);
	});

	// Day d's eating window is paired with the weight change that *ends the
	// following morning* (weight(d+1) − weight(d)); pairing it with the change
	// ending on d's own weigh-in would put most of the predictor after the outcome.
	const correlationResult = $derived.by(() => {
		const analysis = timingAnalysis;
		if (!analysis || analysis.dailyWindows.length < 7) return null;

		const weightByDate = new Map(
			weightFoodData.filter((d) => d.weightKg !== null).map((d) => [d.date, d.weightKg as number])
		);
		if (weightByDate.size < 7) return null;

		const pairs: { windowHours: number; weightChange: number }[] = [];
		for (const w of analysis.dailyWindows) {
			const start = weightByDate.get(w.date);
			const end = weightByDate.get(shiftDate(w.date, 1));
			if (start === undefined || end === undefined) continue;
			pairs.push({ windowHours: w.windowMinutes / 60, weightChange: end - start });
		}

		if (pairs.length < 7) return null;

		return pearsonCorrelation(
			pairs.map((p) => p.windowHours),
			pairs.map((p) => p.weightChange)
		);
	});

	const sampleSize = $derived.by(
		() => correlationResult?.sampleSize ?? timingAnalysis?.dailyWindows.length ?? 0
	);
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));

	const bound = (value: number) => formatNumber(value, 2).replace('-', '−');

	const windowHours = $derived.by(() => {
		const analysis = timingAnalysis;
		if (!analysis) return 0;
		return Math.round((analysis.avgWindowMinutes / 60) * 10) / 10;
	});
</script>

<InsightCard
	{loading}
	title={m.analytics_meal_timing_weight()}
	headline={m.analytics_meal_timing_headline({ hours: avgWindowHours.toString() })}
	figure={timingAnalysis ? formatNumber(windowHours, 1) : undefined}
	figureLabel={m.ledger_insights_window_label()}
	status={correlationResult ? correlationStrength(correlationResult.r) : undefined}
	{confidence}
	{sampleSize}
>
	{#snippet children()}
		{@const analysis = timingAnalysis}
		{#if analysis}
			<DayWindowBar
				startMinutes={minutesFromClock(analysis.avgFirstMealTime)}
				endMinutes={minutesFromClock(analysis.avgLastMealTime)}
				label={m.ledger_insights_window_bar({
					start: analysis.avgFirstMealTime,
					end: analysis.avgLastMealTime
				})}
			/>
			<p class="type-meta text-ink-secondary">
				{analysis.avgFirstMealTime} – {analysis.avgLastMealTime}
			</p>
			{#if correlationResult}
				<CorrelationScale r={correlationResult.r} />
				<div class="flex flex-col">
					<LedgerRow
						label={m.ledger_insights_meal_timing_window_vs_weight()}
						value={signed(correlationResult.r)}
						valueTone={correlationTone(correlationResult.r)}
						density="dense"
					/>
				</div>
				<p class="type-label text-ink-secondary">{m.analytics_window_vs_weight_hint()}</p>
				<p class="type-meta text-ink-secondary">
					{m.analytics_ci95({
						low: bound(correlationResult.ciLow),
						high: bound(correlationResult.ciHigh)
					})} · {m.analytics_p_value({ p: formatNumber(correlationResult.pValue, 3) })}
				</p>
			{/if}
			<p class="type-label text-ink-secondary">{m.analytics_meal_timing_evidence()}</p>
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
