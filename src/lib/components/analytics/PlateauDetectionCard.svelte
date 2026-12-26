<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { computeAdaptiveTDEE, detectPlateau, projectWeight } from '$lib/analytics/tdee';
	import { TDEE_WINDOW_DAYS } from '$lib/analytics/constants.generated';
	import { computeGoalProjection } from '$lib/analytics/weight-goal';
	import { today } from '$lib/utils/dates';
	import { formatKg } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint } from './types';

	let {
		weightFoodData,
		loading,
		windowStart = null,
		targetWeightKg = null,
		targetDate = null
	}: {
		/** Covers the TDEE window, which is longer than the plateau test's own. */
		weightFoodData: WeightFoodPoint[];
		loading: boolean;
		/** First day the plateau test reads; null reads its last days of whatever is there. */
		windowStart?: string | null;
		targetWeightKg?: number | null;
		targetDate?: string | null;
	} = $props();

	const plateau = $derived.by(() => {
		if (weightFoodData.length === 0) return null;
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));
		const calorieSeries = weightFoodData.map((d) => ({ date: d.date, calories: d.calories }));
		const tdee = computeAdaptiveTDEE(weightSeries, calorieSeries, TDEE_WINDOW_DAYS, {
			allowRough: true
		});
		const inWindow = (d: { date: string }) => windowStart === null || d.date >= windowStart;
		return detectPlateau(
			weightSeries.filter(inWindow),
			calorieSeries.filter(inWindow),
			tdee.estimatedTDEE
		);
	});

	const targetProjection = $derived.by(() => {
		if (targetWeightKg == null || weightFoodData.length === 0) return null;
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));
		const calorieSeries = weightFoodData.map((d) => ({ date: d.date, calories: d.calories }));
		const tdee = computeAdaptiveTDEE(weightSeries, calorieSeries, TDEE_WINDOW_DAYS, {
			allowRough: true
		});
		const forecast = projectWeight(
			weightSeries,
			tdee.weeklyRate,
			tdee.confidence,
			tdee.roughEstimate
		);
		return computeGoalProjection({
			currentWeightKg: forecast.currentWeight,
			targetWeightKg,
			targetDate,
			ratePerWeekKg: forecast.weeklyRate,
			asOf: today()
		});
	});

	const headline = $derived.by(() => {
		const p = plateau;
		if (!p || !p.isPlateaued) return m.analytics_plateau_none();
		return m.analytics_plateau_detected({ days: p.plateauDays.toString() });
	});

	const deficitText = (kcal: number) => {
		const rounded = Math.round(kcal);
		return `${rounded < 0 ? '−' : ''}${Math.abs(rounded)} kcal`;
	};
</script>

<InsightCard
	{loading}
	title={m.analytics_plateau()}
	{headline}
	figure={plateau ? plateau.plateauDays.toString() : undefined}
	figureLabel={m.ledger_insights_plateau_days()}
	status={plateau
		? plateau.isPlateaued
			? m.ledger_insights_plateau_status()
			: m.ledger_insights_plateau_status_none()
		: undefined}
	statusTone={plateau?.isPlateaued ? 'warning' : 'positive'}
	confidence={plateau?.confidence ?? 'insufficient'}
	sampleSize={plateau?.sampleSize ?? 0}
	sampleUnit="weigh-ins"
>
	{#snippet children()}
		{#if plateau}
			{#if plateau.isPlateaued || targetProjection}
				<div class="flex flex-col">
					{#if plateau.isPlateaued}
						<LedgerRow label={m.ledger_insights_plateau_cause()} density="dense">
							{#snippet valueContent()}
								<span class="type-body-dense text-ink-secondary">
									{plateau.cause === 'intake_variance'
										? m.ledger_insights_plateau_cause_variance()
										: m.ledger_insights_plateau_cause_none()}
								</span>
							{/snippet}
						</LedgerRow>
						{#if plateau.estimatedDeficit !== null}
							<LedgerRow
								label={m.analytics_plateau_deficit()}
								value={deficitText(plateau.estimatedDeficit)}
								density="dense"
							/>
						{/if}
					{/if}
					{#if targetProjection}
						<LedgerRow
							label={m.analytics_target_distance()}
							value={targetProjection.reached
								? m.weight_target_reached()
								: `${formatKg(Math.abs(targetProjection.remainingKg))} kg`}
							density="dense"
						/>
					{/if}
				</div>
			{/if}
			{#if plateau.isPlateaued}
				{#if plateau.cause === 'intake_variance'}
					<p class="type-label text-ink">{m.analytics_plateau_cause_variance()}</p>
				{/if}
				<p class="type-label text-ink-secondary">{m.analytics_plateau_span_note()}</p>
			{/if}
		{/if}
	{/snippet}
</InsightCard>
