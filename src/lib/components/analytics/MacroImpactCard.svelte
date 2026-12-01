<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import CorrelationScale from '$lib/components/insights/CorrelationScale.svelte';
	import {
		signed,
		correlationStrength,
		correlationTone
	} from '$lib/components/insights/ledger-insights';
	import { pearsonCorrelation, getConfidenceLevel } from '$lib/analytics/correlation';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint, DailyNutrient } from './types';

	type Props = {
		weightFoodData: WeightFoodPoint[];
		nutrientDailyData: DailyNutrient[];
		loading: boolean;
	};

	let { weightFoodData, nutrientDailyData, loading }: Props = $props();

	type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';

	type MacroCorrelation = {
		key: MacroKey;
		label: string;
		r: number;
	};

	const SWATCH: Record<MacroKey, string> = {
		protein: 'bg-protein',
		carbs: 'bg-carbs',
		fat: 'bg-fat',
		fiber: 'bg-fiber'
	};

	const macroCorrelations = $derived.by((): MacroCorrelation[] => {
		if (weightFoodData.length === 0 || nutrientDailyData.length === 0) return [];

		const weightByDate = new Map(
			weightFoodData.filter((d) => d.weightKg !== null).map((d) => [d.date, d.weightKg as number])
		);
		const nutrientByDate = new Map(nutrientDailyData.map((d) => [d.date, d]));

		const dates = [...weightByDate.keys()].sort();
		if (dates.length < 3) return [];

		const weightChanges: { date: string; change: number }[] = [];
		for (let i = 1; i < dates.length; i++) {
			const prev = weightByDate.get(dates[i - 1]);
			const curr = weightByDate.get(dates[i]);
			if (prev !== undefined && curr !== undefined) {
				weightChanges.push({ date: dates[i], change: curr - prev });
			}
		}

		if (weightChanges.length < 3) return [];

		const macros: { key: MacroKey; label: string }[] = [
			{ key: 'protein', label: m.macro_protein() },
			{ key: 'carbs', label: m.macro_carbs() },
			{ key: 'fat', label: m.macro_fat() },
			{ key: 'fiber', label: m.macro_fiber() }
		];

		return macros
			.map(({ key, label }) => {
				const pairs = weightChanges
					.map((wc) => {
						const nutrient = nutrientByDate.get(wc.date);
						if (!nutrient) return null;
						return { x: nutrient[key], y: wc.change };
					})
					.filter((p): p is { x: number; y: number } => p !== null);

				if (pairs.length < 3) return { key, label, r: 0 };

				const result = pearsonCorrelation(
					pairs.map((p) => p.x),
					pairs.map((p) => p.y)
				);
				return { key, label, r: result.r };
			})
			.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
	});

	const sampleSize = $derived.by(() => {
		const wt = weightFoodData.filter((d) => d.weightKg !== null).length;
		const nt = nutrientDailyData.length;
		return Math.min(wt, nt);
	});

	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));
</script>

<InsightCard
	{loading}
	title={m.analytics_macro_impact()}
	headline={m.analytics_macro_impact_headline()}
	figure={macroCorrelations.length > 0 ? signed(macroCorrelations[0].r) : undefined}
	figureLabel={macroCorrelations.length > 0
		? m.ledger_insights_corr_with_weight({ name: macroCorrelations[0].label })
		: undefined}
	status={macroCorrelations.length > 0 ? correlationStrength(macroCorrelations[0].r) : undefined}
	{confidence}
	{sampleSize}
>
	{#snippet children()}
		{@const correlations = macroCorrelations}
		{#if correlations.length > 0}
			<CorrelationScale r={correlations[0].r} />
			<div class="flex flex-col">
				{#each correlations as macro (macro.key)}
					<LedgerRow
						label={macro.label}
						value={signed(macro.r)}
						valueTone={correlationTone(macro.r)}
						density="dense"
					>
						{#snippet leading()}
							<span class="size-2.5 shrink-0 rounded-[2px] {SWATCH[macro.key]}" aria-hidden="true"
							></span>
						{/snippet}
					</LedgerRow>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
