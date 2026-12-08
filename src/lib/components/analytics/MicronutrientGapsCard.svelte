<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import CorrelationScale from '$lib/components/insights/CorrelationScale.svelte';
	import { signed, correlationStrength } from '$lib/components/insights/ledger-insights';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import { computeNutrientOutcomeCorrelations } from '$lib/analytics/nutrient-correlation';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import { RDA_VALUES } from '$lib/analytics/rda';
	import { assessAdequacy, type AdequacyVerdict } from '$lib/analytics/nutrient-reference';
	import { nutrientReferenceTable } from '$lib/analytics/nutrient-reference-sets';
	import { MIN_NUTRIENT_COVERAGE } from '$lib/analytics/constants.generated';
	import { shiftDate } from '$lib/utils/dates';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint, DailyNutrient } from './types';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		weightFoodData: WeightFoodPoint[];
		nutrientDailyData: DailyNutrient[];
		loading: boolean;
	};

	let { weightFoodData, nutrientDailyData, loading }: Props = $props();

	const prefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	const sex = $derived(prefs.value?.biologicalSex ?? null);
	const references = $derived(
		nutrientReferenceTable(prefs.value?.nutrientReferenceSet, prefs.value?.customNutrientReferences)
	);

	// Outcome is the day-over-day weight *change* ending the next morning: two
	// trending level series (intake, body weight) correlate spuriously.
	const weightDeltas = $derived.by(() => {
		const byDate = new Map(
			weightFoodData.filter((d) => d.weightKg !== null).map((d) => [d.date, d.weightKg as number])
		);
		const deltas: { date: string; value: number }[] = [];
		for (const [date, kg] of byDate) {
			const next = byDate.get(shiftDate(date, 1));
			if (next !== undefined) deltas.push({ date, value: next - kg });
		}
		return deltas;
	});

	const nutrientCorrelations = $derived.by(() => {
		if (weightDeltas.length === 0 || nutrientDailyData.length === 0) return [];

		const dailyNutrients = nutrientDailyData.map((d) => ({
			date: d.date,
			nutrients: Object.fromEntries(
				RDA_VALUES.map((rda) => {
					const raw = d[rda.nutrientKey];
					const coverage = d[`${rda.nutrientKey}Coverage`];
					const covered = typeof coverage !== 'number' || coverage >= MIN_NUTRIENT_COVERAGE;
					return [rda.nutrientKey, typeof raw === 'number' && covered ? raw : null];
				})
			) as Record<string, number | null>
		}));

		return computeNutrientOutcomeCorrelations(dailyNutrients, weightDeltas, 0);
	});

	const avgCalories = $derived.by(() =>
		nutrientDailyData.length > 0
			? nutrientDailyData.reduce((s, d) => s + d.calories, 0) / nutrientDailyData.length
			: null
	);

	const avgNutrients = $derived.by(() => {
		const avgs = new Map<string, number>();
		for (const rda of RDA_VALUES) {
			const values: number[] = [];
			for (const day of nutrientDailyData) {
				const raw = day[rda.nutrientKey];
				if (typeof raw === 'number') values.push(raw);
			}
			if (values.length > 0) {
				avgs.set(rda.nutrientKey, values.reduce((s, v) => s + v, 0) / values.length);
			}
		}
		return avgs;
	});

	const bound = (value: number) => formatNumber(value, 2).replace('-', '−');

	const displayName = (key: string, fallback: string) => {
		if (key === 'fiber') return m.macro_fiber();
		const def = NUTRIENT_BY_KEY.get(key);
		return def ? nutrientName(def) : fallback;
	};

	const displayNutrients = $derived.by(() => {
		const corrs = nutrientCorrelations;
		const avgs = avgNutrients;
		return corrs
			.slice(0, 6)
			.map((nc) => {
				const rda = references.find((r) => r.nutrientKey === nc.nutrientKey);
				const avg = avgs.get(nc.nutrientKey);
				if (!rda || avg === undefined) return null;
				const assessment = assessAdequacy(rda, avg, sex, avgCalories);
				return {
					key: nc.nutrientKey,
					label: displayName(nc.nutrientKey, rda.label),
					unit: rda.unit,
					pct: Math.round(Math.min(assessment.pct, 200)),
					verdict: assessment.verdict,
					r: nc.correlation.r,
					ciLow: nc.correlation.ciLow,
					ciHigh: nc.correlation.ciHigh,
					qValue: nc.qValue,
					comparisons: nc.comparisons,
					avg: Math.round(avg * 10) / 10
				};
			})
			.filter((n): n is NonNullable<typeof n> => n !== null);
	});

	const VERDICT_TONE: Partial<
		Record<AdequacyVerdict, 'ink' | 'secondary' | 'warning' | 'destructive'>
	> = {
		likely_adequate: 'ink',
		likely_inadequate: 'destructive',
		uncertain: 'warning',
		no_conclusion: 'secondary'
	};

	const comparisons = $derived.by(() => nutrientCorrelations[0]?.comparisons ?? 0);

	const sampleSize = $derived.by(() => Math.min(weightDeltas.length, nutrientDailyData.length));
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));
</script>

<InsightCard
	{loading}
	title={m.analytics_micronutrient_gaps()}
	headline={m.analytics_micronutrient_gaps_headline()}
	figure={displayNutrients.length > 0 ? signed(displayNutrients[0].r) : undefined}
	figureLabel={displayNutrients.length > 0
		? m.ledger_insights_corr_with_weight({ name: displayNutrients[0].label })
		: undefined}
	status={displayNutrients.length > 0 ? correlationStrength(displayNutrients[0].r) : undefined}
	{confidence}
	{sampleSize}
>
	{#snippet children()}
		{@const nutrients = displayNutrients}
		{#if nutrients.length > 0}
			<CorrelationScale r={nutrients[0].r} />
			<div class="flex flex-col">
				{#each nutrients as nutrient (nutrient.key)}
					<InsightBarRow
						label={nutrient.label}
						value="{nutrient.pct}%"
						valueTone={VERDICT_TONE[nutrient.verdict] ?? 'warning'}
						progress={Math.min(nutrient.pct, 100) / 100}
						caption="r = {signed(nutrient.r)} · {m.analytics_ci95({
							low: bound(nutrient.ciLow),
							high: bound(nutrient.ciHigh)
						})} · {m.analytics_q_value({ q: formatNumber(nutrient.qValue, 3) })}"
					/>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">
				{m.analytics_screened({ n: comparisons.toString() })} · {m.analytics_correlation_disclaimer()}
			</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
