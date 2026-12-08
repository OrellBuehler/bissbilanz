<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import CorrelationScale from '$lib/components/insights/CorrelationScale.svelte';
	import { signed, correlationStrength } from '$lib/components/insights/ledger-insights';
	import { computeSodiumWeightCorrelation } from '$lib/analytics/sodium-weight';
	import { sodiumCeilingMg } from '$lib/analytics/nutrient-reference-sets';
	import { MIN_NUTRIENT_COVERAGE } from '$lib/analytics/constants.generated';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint } from './types';
	import { formatNumber } from '$lib/utils/number';

	type NutrientEntry = {
		date: string;
		calories: number;
		sodium: number | null;
		[key: string]: unknown;
	};

	let {
		weightFoodData,
		nutrientData,
		loading
	}: {
		weightFoodData: WeightFoodPoint[];
		nutrientData: NutrientEntry[];
		loading: boolean;
	} = $props();

	const prefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	const ceilingMg = $derived(
		sodiumCeilingMg(prefs.value?.nutrientReferenceSet, prefs.value?.customNutrientReferences)
	);

	const sodiumResult = $derived.by(() => {
		if (weightFoodData.length === 0 || nutrientData.length === 0) return null;

		const dailyNutrients = aggregateEntriesByDay(nutrientData, ['sodium'] as const)
			.filter((day) => day.values.sodium !== null)
			.map((day) => ({
				date: day.date,
				sodium: day.values.sodium as number,
				coverage: day.coverage.sodium
			}));
		const weightSeries = weightFoodData.map((d) => ({ date: d.date, weightKg: d.weightKg }));

		return computeSodiumWeightCorrelation(
			dailyNutrients,
			weightSeries,
			MIN_NUTRIENT_COVERAGE,
			ceilingMg
		);
	});

	const headline = $derived.by(() => {
		const r = sodiumResult;
		if (!r || r.confidence === 'insufficient') return m.analytics_sodium_no_pattern();
		if (r.avgWeightDeltaAfterHighSodium === null) return m.analytics_sodium_no_pattern();
		const delta = r.avgWeightDeltaAfterHighSodium;
		const sign = delta >= 0 ? '+' : '';
		return m.analytics_sodium_headline({ delta: `${sign}${formatNumber(delta, 2)}` });
	});

	const formatSodium = (mg: number) =>
		mg >= 1000 ? `${formatNumber(mg / 1000, 1)} g` : `${Math.round(mg)} mg`;

	const r = $derived(sodiumResult?.correlation.r ?? 0);
	const sodiumDef = NUTRIENT_BY_KEY.get('sodium');
	const sodiumName = sodiumDef ? nutrientName(sodiumDef) : 'Sodium';
</script>

<InsightCard
	{loading}
	title={m.analytics_sodium()}
	{headline}
	figure={sodiumResult && sodiumResult.confidence !== 'insufficient' ? signed(r) : undefined}
	figureLabel={m.ledger_insights_corr_with_weight({ name: sodiumName })}
	status={sodiumResult && sodiumResult.confidence !== 'insufficient'
		? correlationStrength(r)
		: undefined}
	confidence={sodiumResult?.confidence ?? 'insufficient'}
	sampleSize={sodiumResult?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if sodiumResult && sodiumResult.confidence !== 'insufficient'}
			<CorrelationScale {r} />
			<div class="flex flex-col">
				<LedgerRow
					label={m.analytics_sodium_avg()}
					value={formatSodium(sodiumResult.avgSodium)}
					density="dense"
				/>
				<LedgerRow
					label={m.ledger_insights_sodium_high_days({
						amount: `${formatNumber(sodiumResult.ceilingMg)} mg`
					})}
					value={sodiumResult.highSodiumDays}
					density="dense"
				/>
				{#if sodiumResult.avgWeightDeltaAfterHighSodium !== null}
					<LedgerRow
						label={m.analytics_sodium_delta()}
						value="{signed(sodiumResult.avgWeightDeltaAfterHighSodium)} kg"
						density="dense"
					/>
				{/if}
			</div>
			{#if sodiumResult.correlation.pValue !== null && sodiumResult.correlation.ciLow !== null && sodiumResult.correlation.ciHigh !== null}
				<p class="type-meta text-ink-secondary">
					r = {signed(r)} · {m.analytics_ci95({
						low: formatNumber(sodiumResult.correlation.ciLow, 2),
						high: formatNumber(sodiumResult.correlation.ciHigh, 2)
					})} · {m.analytics_p_value({ p: formatNumber(sodiumResult.correlation.pValue, 3) })}
				</p>
			{/if}
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{/if}
	{/snippet}
</InsightCard>
