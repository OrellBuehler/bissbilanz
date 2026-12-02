<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import DayWindowBar from '$lib/components/insights/DayWindowBar.svelte';
	import InkBars from '$lib/components/insights/InkBars.svelte';
	import { minutesFromClock } from '$lib/components/insights/ledger-insights';
	import { shortDateTick } from '$lib/components/charts/ledger-chart';
	import { extractMealTimingPatterns } from '$lib/analytics/meal-timing';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import { formatDuration, summarizeFasts, type CompletedFast } from '$lib/utils/fasting';
	import * as m from '$lib/paraglide/messages';
	import type { MealEntry } from './types';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		mealTimingData: MealEntry[];
		fasts?: CompletedFast[];
		loading: boolean;
	};

	let { mealTimingData, fasts = [], loading }: Props = $props();

	// Logged fasts are the user's own record of the fasting side of the day; the
	// eating window above is only inferred from meal timestamps, so the two are
	// shown side by side rather than merged.
	const fastSummary = $derived(summarizeFasts(fasts, Date.now()));

	const analysis = $derived.by(() => {
		if (mealTimingData.length === 0) return null;
		return extractMealTimingPatterns(mealTimingData, deviceTimeZone());
	});

	const avgWindowHours = $derived.by(() => {
		const a = analysis;
		if (!a) return 0;
		return Math.round((a.avgWindowMinutes / 60) * 10) / 10;
	});

	const windowTrend = $derived.by(() => {
		const a = analysis;
		if (!a || a.dailyWindows.length < 7) return [];
		return a.dailyWindows.slice(-14).map((w) => ({
			date: w.date,
			hours: Math.round((w.windowMinutes / 60) * 10) / 10
		}));
	});

	const sampleSize = $derived.by(() => analysis?.dailyWindows.length ?? 0);
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));
	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(cardEstimate('eating-window', confidence, sampleSize));
</script>

<InsightCard
	{loading}
	title={m.analytics_eating_window()}
	headline={m.analytics_eating_window_headline({ hours: formatNumber(avgWindowHours) })}
	figure={analysis ? formatNumber(avgWindowHours, 1) : undefined}
	figureLabel={m.ledger_insights_window_label()}
	{...estimate}
	{sampleSize}
>
	{#snippet children()}
		{@const a = analysis}
		{#if a}
			<DayWindowBar
				startMinutes={minutesFromClock(a.avgFirstMealTime)}
				endMinutes={minutesFromClock(a.avgLastMealTime)}
				label={m.ledger_insights_window_bar({ start: a.avgFirstMealTime, end: a.avgLastMealTime })}
			/>
			<div class="flex flex-col">
				<LedgerRow
					label={m.ledger_insights_first_meal()}
					value={a.avgFirstMealTime}
					density="dense"
				/>
				<LedgerRow
					label={m.ledger_insights_last_meal()}
					value={a.avgLastMealTime}
					density="dense"
				/>
				<LedgerRow
					label={m.ledger_insights_late_night()}
					suffix={m.ledger_insights_share_of_days()}
					value="{Math.round(a.lateNightFrequency)}%"
					valueTone={a.lateNightFrequency > 20 ? 'warning' : 'secondary'}
					density="dense"
				/>
				{#if fastSummary.total > 0}
					<LedgerRow
						label={m.analytics_avg_logged_fast()}
						caption={m.analytics_logged_fasts_count({ count: fastSummary.total })}
						value={formatDuration(fastSummary.averageMinutes * 60_000)}
						density="dense"
					/>
				{/if}
			</div>
			{#if windowTrend.length > 0}
				<div class="flex flex-col gap-2">
					<p class="type-label text-ink-secondary">
						{m.analytics_window_trend({ days: windowTrend.length.toString() })}
					</p>
					<InkBars
						label={m.ledger_insights_window_trend_label({ days: windowTrend.length })}
						bars={windowTrend.map((d) => ({
							key: d.date,
							value: d.hours,
							title: `${shortDateTick(d.date)}: ${formatNumber(d.hours)} h`
						}))}
						ticks={[
							{ at: 0, label: shortDateTick(windowTrend[0].date) },
							{ at: 1, label: shortDateTick(windowTrend[windowTrend.length - 1].date) }
						]}
					/>
				</div>
			{/if}
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
