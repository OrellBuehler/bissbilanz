<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow, { type LedgerRowTone } from '$lib/components/ledger/LedgerRow.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { computeAdaptiveTDEE, projectWeight } from '$lib/analytics/tdee';
	import { TDEE_ROUGH_MIN_WEIGH_INS, TDEE_WINDOW_DAYS } from '$lib/analytics/constants.generated';
	import { computeGoalProjection } from '$lib/analytics/weight-goal';
	import { classifyWeightChangeTone, type DirectionTone } from '$lib/analytics/weight-direction';
	import { today } from '$lib/utils/dates';
	import { dayLabel } from '$lib/utils/ledger-dates';
	import { formatKg } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint } from './types';

	let {
		weightFoodData,
		loading,
		targetWeightKg = null,
		targetDate = null
	}: {
		weightFoodData: WeightFoodPoint[];
		loading: boolean;
		targetWeightKg?: number | null;
		targetDate?: string | null;
	} = $props();

	const forecast = $derived.by(() => {
		if (weightFoodData.length === 0) return null;
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));
		const calorieSeries = weightFoodData.map((d) => ({ date: d.date, calories: d.calories }));
		const tdee = computeAdaptiveTDEE(weightSeries, calorieSeries, TDEE_WINDOW_DAYS, {
			allowRough: true
		});
		return projectWeight(weightSeries, tdee.weeklyRate, tdee.confidence, tdee.roughEstimate);
	});

	const headline = $derived.by(() => {
		const f = forecast;
		if (!f || f.day30 === null) return m.analytics_forecast_no_data();
		return m.analytics_forecast_headline({ weight: f.day30.toFixed(1) });
	});

	const targetProjection = $derived(
		forecast
			? computeGoalProjection({
					currentWeightKg: forecast.currentWeight,
					targetWeightKg,
					targetDate,
					ratePerWeekKg: forecast.weeklyRate,
					asOf: today()
				})
			: null
	);

	// The direction that counts as progress toward the user's goal. Without a
	// resolvable target (no target weight, or already within it) this is
	// `null`, and every forecasted change below is displayed as neutral —
	// weight loss is not assumed to be the objective.
	const goalDirection = $derived(targetProjection?.direction ?? null);

	const TONE: Record<DirectionTone, LedgerRowTone> = {
		favorable: 'positive',
		unfavorable: 'warning',
		neutral: 'secondary'
	};

	const formatWeight = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} kg`);

	const rateTone = $derived<LedgerRowTone>(
		forecast ? TONE[classifyWeightChangeTone(forecast.weeklyRate, goalDirection)] : 'secondary'
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_forecast()}
	{headline}
	figure={forecast && forecast.currentWeight !== null
		? forecast.currentWeight.toFixed(1)
		: undefined}
	figureLabel={m.ledger_day_kg()}
	confidence={forecast?.confidence ?? 'insufficient'}
	sampleSize={forecast?.sampleSize ?? 0}
	sampleUnit="weigh-ins"
	minSampleSize={TDEE_ROUGH_MIN_WEIGH_INS}
	roughNote={forecast?.roughEstimate ? m.ledger_insights_rough_forecast() : undefined}
>
	{#snippet children()}
		{#if forecast && forecast.currentWeight !== null}
			<!-- As on the phones: the smoothed weight now, the weekly rate (toned by the
			     goal's direction), then where that rate leads. -->
			<div class="flex flex-col">
				<LedgerRow
					label={m.analytics_forecast_rate()}
					value="{signed(forecast.weeklyRate)} {m.analytics_kg_per_week()}"
					valueTone={rateTone}
					density="dense"
				/>
				<LedgerRow
					label={m.analytics_forecast_30d()}
					value={formatWeight(forecast.day30)}
					density="dense"
				/>
				<LedgerRow
					label={m.analytics_forecast_60d()}
					value={formatWeight(forecast.day60)}
					density="dense"
				/>
				<LedgerRow
					label={m.analytics_forecast_90d()}
					value={formatWeight(forecast.day90)}
					density="dense"
				/>
				{#if targetProjection}
					<LedgerRow
						label={m.analytics_forecast_target_eta()}
						suffix="{formatKg(targetProjection.targetWeightKg)} kg"
						value={targetProjection.reached
							? m.weight_target_reached()
							: targetProjection.projectedDate
								? dayLabel(targetProjection.projectedDate)
								: '—'}
						caption={!targetProjection.reached && !targetProjection.projectedDate
							? m.analytics_forecast_target_none()
							: undefined}
						density="dense"
					/>
				{/if}
			</div>
			{#if targetProjection && targetProjection.projectedDate && !targetProjection.reached}
				<p class="type-label text-ink-secondary">{m.analytics_forecast_target_basis()}</p>
			{/if}
			<p class="type-label text-ink-secondary">
				{m.analytics_forecast_anchor()} · {m.analytics_forecast_disclaimer()}
			</p>
		{/if}
	{/snippet}
</InsightCard>
