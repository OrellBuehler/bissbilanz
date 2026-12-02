<script lang="ts">
	import { onMount } from 'svelte';
	import InsightCard from './InsightCard.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import { signed, correlationStrength } from '$lib/components/insights/ledger-insights';
	import { computeCaloricLag } from '$lib/analytics/caloric-lag';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { api } from '$lib/api/client';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import type { WeightFoodPoint } from './types';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		weightFoodData: WeightFoodPoint[];
		loading: boolean;
	};

	let { weightFoodData, loading }: Props = $props();

	let overrideLag = $state<number | null>(null);

	const lagResult = $derived.by(() => {
		if (weightFoodData.length === 0) return null;
		const calorieData = weightFoodData
			.filter((d) => d.calories !== null)
			.map((d) => ({ date: d.date, value: d.calories }));
		const weightData = weightFoodData
			.filter((d) => d.weightKg !== null)
			.map((d) => ({ date: d.date, value: d.weightKg }));
		return computeCaloricLag(calorieData, weightData, 7);
	});

	const bestLag = $derived.by(() => overrideLag ?? lagResult?.bestLag ?? null);

	const bestR = $derived.by(
		() => lagResult?.results.find((r) => r.lag === bestLag)?.correlation?.r ?? null
	);

	const sampleSize = $derived.by(() => {
		const result = lagResult;
		if (!result) return 0;
		const validResults = result.results.filter((r) => r.correlation !== null);
		return validResults.length > 0 ? (validResults[0].correlation?.sampleSize ?? 0) : 0;
	});

	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));

	const headline = $derived.by(() => {
		const lag = bestLag;
		if (lag === null) return m.analytics_caloric_lag_no_result();
		return m.analytics_caloric_lag_headline({ days: lag.toString() });
	});

	const maxAbsR = $derived.by(() => {
		const result = lagResult;
		if (!result) return 0;
		let max = 0;
		for (const r of result.results) {
			if (r.correlation !== null) {
				const abs = Math.abs(r.correlation.r);
				if (abs > max) max = abs;
			}
		}
		return max;
	});

	const lagOptions = $derived([
		{ value: 'auto', label: m.ledger_insights_caloric_lag_auto() },
		...[1, 2, 3, 4, 5, 6, 7].map((day) => ({ value: String(day), label: String(day) }))
	]);

	let initialOverride: number | null = null;

	const saveOverride = (lag: number | null) => {
		if (lag === initialOverride) return;
		initialOverride = lag;
		preferencesService.update({ caloricLagDaysOverride: lag });
	};

	onMount(async () => {
		try {
			const { data } = await api.GET('/api/preferences');
			if (data) {
				const saved = data.preferences.caloricLagDaysOverride ?? null;
				overrideLag = saved;
				initialOverride = saved;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'load caloric lag override preference' } });
		}
	});
</script>

<InsightCard
	{loading}
	title={m.analytics_caloric_lag()}
	{headline}
	figure={bestLag !== null ? bestLag.toString() : undefined}
	figureLabel={bestLag === 1
		? m.ledger_insights_caloric_lag_unit_one()
		: m.ledger_insights_caloric_lag_unit_other()}
	status={bestR !== null ? correlationStrength(bestR) : undefined}
	{confidence}
	{sampleSize}
>
	{#snippet children()}
		{#if lagResult}
			<div class="flex flex-col">
				{#each lagResult.results as result (result.lag)}
					{@const isActive = result.lag === bestLag}
					<InsightBarRow
						label={m.analytics_caloric_lag_day({ n: result.lag.toString() })}
						value={result.correlation ? signed(result.correlation.r) : '—'}
						valueTone={isActive ? 'ink' : 'secondary'}
						progress={result.correlation && maxAbsR > 0
							? Math.abs(result.correlation.r) / maxAbsR
							: 0}
						fillClass={isActive ? 'bg-ink' : 'bg-ink-tertiary'}
						caption={result.qValue !== null
							? m.analytics_q_value({ q: formatNumber(result.qValue, 2) })
							: undefined}
					/>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">
				{m.analytics_caloric_lag_tested({ n: lagResult.comparisons.toString() })} ·
				{m.analytics_caloric_lag_fluid_note()}
			</p>
			<div class="flex flex-col gap-2">
				<p class="type-label text-ink-secondary">{m.analytics_caloric_lag_override()}</p>
				<SegmentedRange
					fill
					label={m.analytics_caloric_lag_override()}
					options={lagOptions}
					value={overrideLag === null ? 'auto' : String(overrideLag)}
					onChange={(value) => {
						const lag = value === 'auto' ? null : Number(value);
						overrideLag = lag;
						saveOverride(lag);
					}}
				/>
			</div>
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{/if}
	{/snippet}
</InsightCard>
