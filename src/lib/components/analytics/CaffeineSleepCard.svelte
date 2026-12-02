<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import { clockFromMinutes } from '$lib/components/insights/ledger-insights';
	import { computeCaffeineSleepCutoff } from '$lib/analytics/caffeine-sleep';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { DEFAULT_CAFFEINE_CUTOFF_HOUR } from '$lib/analytics/constants.generated';
	import * as m from '$lib/paraglide/messages';
	import { formatNumber } from '$lib/utils/number';

	type CaffeineEntry = {
		date: string;
		eatenAt: string | null;
		caffeine: number | null;
	};

	type SleepPoint = {
		date: string;
		sleepQuality: number | null;
		sleepDurationMinutes: number | null;
	};

	let {
		nutrientEntries = [],
		sleepFoodData = [],
		loading = false
	}: {
		nutrientEntries: CaffeineEntry[];
		sleepFoodData: SleepPoint[];
		loading?: boolean;
	} = $props();

	const caffeineEntries = $derived(
		nutrientEntries.filter((e) => e.caffeine !== null && e.caffeine > 0)
	);
	const sleepData = $derived(sleepFoodData);

	const result = $derived.by(() => {
		if (caffeineEntries.length === 0 || sleepData.length === 0) return null;
		return computeCaffeineSleepCutoff(
			caffeineEntries.map((e) => ({
				date: e.date,
				eatenAt: e.eatenAt,
				caffeine: e.caffeine ?? 0
			})),
			sleepData,
			deviceTimeZone()
		);
	});

	const headline = $derived.by(() => {
		if (!result || result.estimatedCutoffHour === null) {
			return m.analytics_caffeine_no_pattern({
				hour: (result?.defaultCutoffHour ?? DEFAULT_CAFFEINE_CUTOFF_HOUR).toString()
			});
		}
		return m.analytics_caffeine_cutoff({ hour: result.estimatedCutoffHour.toString() });
	});

	const confidence = $derived(result?.confidence ?? 'insufficient');
	const sampleSize = $derived(result?.sampleSize ?? 0);
	const hourlyImpact = $derived(result?.hourlyImpact ?? []);

	const cutoffHour = $derived(result?.estimatedCutoffHour ?? null);
	const figureHour = $derived(
		cutoffHour ?? result?.defaultCutoffHour ?? DEFAULT_CAFFEINE_CUTOFF_HOUR
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_caffeine_sleep()}
	{headline}
	figure={result ? clockFromMinutes(figureHour * 60) : undefined}
	figureLabel={cutoffHour !== null
		? m.ledger_insights_caffeine_cutoff()
		: m.ledger_insights_caffeine_default()}
	{confidence}
	{sampleSize}
	sampleUnit="nights"
>
	{#snippet children()}
		{#if hourlyImpact.length > 0}
			<p class="type-label text-ink-secondary">{m.analytics_caffeine_quality()}</p>
			<div class="flex flex-col">
				{#each hourlyImpact as bucket (bucket.hour)}
					{@const isAfterCutoff = cutoffHour !== null && bucket.hour >= cutoffHour}
					<InsightBarRow
						label={clockFromMinutes(bucket.hour * 60)}
						labelMono
						suffix={isAfterCutoff ? m.ledger_insights_caffeine_after_cutoff() : undefined}
						value={formatNumber(bucket.avgQuality, 1)}
						progress={bucket.avgQuality / 10}
						fillClass={isAfterCutoff ? 'bg-ink-tertiary' : 'bg-ink'}
					/>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">
				{#if result && result.pValue !== null}
					{m.analytics_caffeine_tested({
						n: result.comparisons.toString(),
						p: formatNumber(result.pValue, 3)
					})} ·
				{/if}
				{m.analytics_caffeine_evidence()}
			</p>
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
