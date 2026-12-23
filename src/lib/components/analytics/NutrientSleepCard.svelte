<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import CorrelationScale from '$lib/components/insights/CorrelationScale.svelte';
	import {
		signed,
		correlationStrength,
		correlationTone
	} from '$lib/components/insights/ledger-insights';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import { computeNutrientOutcomeCorrelations } from '$lib/analytics/nutrient-correlation';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import { RDA_VALUES } from '$lib/analytics/rda';
	import * as m from '$lib/paraglide/messages';
	import type { DailyNutrient } from './types';

	type SleepFoodPoint = {
		date: string;
		eveningCalories: number | null;
		sleepDurationMinutes: number | null;
		sleepQuality: number | null;
	};

	let {
		sleepFoodData = [],
		nutrientSeries = [],
		loading = false
	}: {
		sleepFoodData: SleepFoodPoint[];
		nutrientSeries: DailyNutrient[];
		loading?: boolean;
	} = $props();

	const CORE_NUTRIENT_RDAS: typeof RDA_VALUES = [
		{ nutrientKey: 'calories', unit: 'kcal', label: 'Calories' },
		{ nutrientKey: 'protein', unit: 'g', label: 'Protein' },
		{ nutrientKey: 'carbs', unit: 'g', label: 'Carbs' },
		{ nutrientKey: 'fat', unit: 'g', label: 'Fat' }
	].map((core) => ({
		...core,
		rdaMale: 0,
		rdaFemale: 0,
		earMale: null,
		earFemale: null,
		referenceType: 'ai' as const,
		per1000Kcal: null
	}));

	const availableRdas = $derived.by(() => {
		if (nutrientSeries.length === 0) return [];
		const sample = nutrientSeries[0];
		const allRdas = [...CORE_NUTRIENT_RDAS, ...RDA_VALUES];
		return allRdas.filter(
			(rda) => sample[rda.nutrientKey] !== undefined && sample[rda.nutrientKey] !== null
		);
	});

	const correlations = $derived.by(() => {
		if (sleepFoodData.length === 0 || nutrientSeries.length === 0) return [];

		const sleepOutcomes = sleepFoodData
			.filter((d) => d.sleepQuality !== null)
			.map((d) => ({ date: d.date, value: d.sleepQuality as number }));

		if (sleepOutcomes.length < 7) return [];

		const rdas = availableRdas;
		const dailyNutrients = nutrientSeries.map((d) => ({
			date: d.date,
			nutrients: Object.fromEntries(
				rdas.map((rda) => [
					rda.nutrientKey,
					(d[rda.nutrientKey] as number | null | undefined) ?? null
				])
			) as Record<string, number | null>
		}));

		// A night carries the date of the morning it ends: day D pairs with D + 1.
		return computeNutrientOutcomeCorrelations(dailyNutrients, sleepOutcomes, 1).slice(0, 8);
	});

	const sampleSize = $derived.by(() => sleepFoodData.filter((d) => d.sleepQuality !== null).length);
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));

	const MACRO_LABELS: Record<string, () => string> = {
		calories: m.macro_calories,
		protein: m.macro_protein,
		carbs: m.macro_carbs,
		fat: m.macro_fat,
		fiber: m.macro_fiber
	};

	const nutrientDisplayName = (key: string) => {
		const macro = MACRO_LABELS[key];
		if (macro) return macro();
		const def = NUTRIENT_BY_KEY.get(key);
		if (def) return nutrientName(def);
		return availableRdas.find((r) => r.nutrientKey === key)?.label ?? key;
	};
</script>

<InsightCard
	{loading}
	title={m.analytics_nutrient_sleep()}
	headline={m.analytics_nutrient_sleep_headline()}
	figure={correlations.length > 0 ? signed(correlations[0].correlation.r) : undefined}
	figureLabel={correlations.length > 0
		? m.ledger_insights_corr_with_sleep({ name: nutrientDisplayName(correlations[0].nutrientKey) })
		: undefined}
	status={correlations.length > 0 ? correlationStrength(correlations[0].correlation.r) : undefined}
	{confidence}
	{sampleSize}
	sampleUnit="nights"
>
	{#snippet children()}
		{@const corrs = correlations}
		{#if corrs.length > 0}
			<CorrelationScale r={corrs[0].correlation.r} />
			<div class="flex flex-col">
				{#each corrs as nc (nc.nutrientKey)}
					<LedgerRow
						label={nutrientDisplayName(nc.nutrientKey)}
						value={signed(nc.correlation.r)}
						valueTone={correlationTone(nc.correlation.r)}
						density="dense"
					/>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">
				{m.analytics_screened({ n: corrs[0].comparisons.toString() })} · {m.analytics_correlation_disclaimer()}
			</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
