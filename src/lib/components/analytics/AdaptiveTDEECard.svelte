<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { computeAdaptiveTDEE, windowInputs } from '$lib/analytics/tdee';
	import { formatKcal } from '$lib/utils/number';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint } from './types';

	let {
		weightFoodData,
		loading
	}: {
		weightFoodData: WeightFoodPoint[];
		loading: boolean;
	} = $props();

	const TDEE_WINDOW_DAYS = 14;
	// Mirrors computeAdaptiveTDEE's own thresholds — kept in sync here so the
	// "insufficient" message can name which of the two is actually missing.
	const MIN_WEIGH_INS = 5;
	const MIN_CALORIE_DAYS = 10;

	const tdee = $derived.by(() => {
		if (weightFoodData.length === 0) return null;
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));
		const calorieSeries = weightFoodData.map((d) => ({ date: d.date, calories: d.calories }));
		return computeAdaptiveTDEE(weightSeries, calorieSeries, TDEE_WINDOW_DAYS);
	});

	// TDEE needs both weigh-ins *and* logged-calorie days; `sampleSize` alone
	// (weigh-ins only) can read as "0 more days" while calories are the real gap.
	const insufficientReason = $derived.by(() => {
		const t = tdee;
		if (!t || t.confidence !== 'insufficient') return undefined;
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));
		const calorieSeries = weightFoodData.map((d) => ({ date: d.date, calories: d.calories }));
		const { weights, calories } = windowInputs(weightSeries, calorieSeries, TDEE_WINDOW_DAYS);
		const needWeighIns = Math.max(0, MIN_WEIGH_INS - weights.length);
		const needDays = Math.max(0, MIN_CALORIE_DAYS - calories.length);
		if (needWeighIns > 0 && needDays > 0) {
			return m.analytics_tdee_needs_both({
				weighins: needWeighIns.toString(),
				days: needDays.toString()
			});
		}
		if (needWeighIns > 0)
			return m.analytics_tdee_needs_weighins({ count: needWeighIns.toString() });
		if (needDays > 0) return m.analytics_tdee_needs_days({ count: needDays.toString() });
		return undefined;
	});

	const headline = $derived.by(() => {
		const t = tdee;
		if (!t || t.estimatedTDEE === null) return m.analytics_tdee_no_data();
		return m.analytics_tdee_headline({ kcal: formatKcal(t.estimatedTDEE) });
	});

	const trendLabel = $derived.by(() => {
		const t = tdee;
		if (!t || t.estimatedTDEE === null) return undefined;
		if (t.trend === 'loss') return m.ledger_insights_tdee_trend_loss();
		if (t.trend === 'gain') return m.ledger_insights_tdee_trend_gain();
		return m.ledger_insights_tdee_trend_stable();
	});

	const intakeShare = $derived.by(() => {
		const t = tdee;
		if (!t || t.estimatedTDEE === null || t.estimatedTDEE === 0) return 0;
		return t.avgIntake / t.estimatedTDEE;
	});
</script>

<InsightCard
	{loading}
	title={m.analytics_tdee()}
	{headline}
	figure={tdee && tdee.estimatedTDEE !== null ? formatKcal(tdee.estimatedTDEE) : undefined}
	figureLabel={m.ledger_insights_kcal_per_day()}
	status={trendLabel}
	confidence={tdee?.confidence ?? 'insufficient'}
	sampleSize={tdee?.sampleSize ?? 0}
	sampleUnit="weigh-ins"
	{insufficientReason}
>
	{#snippet children()}
		{#if tdee && tdee.estimatedTDEE !== null}
			<div class="flex flex-col">
				<InsightBarRow
					label={m.analytics_tdee_intake()}
					value="{formatKcal(tdee.avgIntake)} {m.ledger_insights_kcal_per_day()}"
					progress={intakeShare}
					fillClass="bg-calories"
					barText={m.ledger_insights_intake_of_expenditure({
						pct: Math.round(intakeShare * 100)
					})}
				/>
				<LedgerRow
					label={m.analytics_tdee_expenditure()}
					value="{formatKcal(tdee.estimatedTDEE)} {m.ledger_insights_kcal_per_day()}"
					density="dense"
				/>
				<LedgerRow
					label={m.analytics_tdee_rate()}
					value="{signed(tdee.weeklyRate)} {m.analytics_kg_per_week()}"
					density="dense"
				/>
			</div>
		{/if}
	{/snippet}
</InsightCard>
