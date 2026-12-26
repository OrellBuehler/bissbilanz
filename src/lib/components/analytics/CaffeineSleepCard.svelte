<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { clockFromMinutes } from '$lib/components/insights/ledger-insights';
	import { computeCaffeineSleepCutoff } from '$lib/analytics/caffeine-sleep';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { CAFFEINE_BEDTIME_NIGHTS } from '$lib/analytics/constants.generated';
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
		sleepWithBedtime = [],
		loading = false
	}: {
		nutrientEntries: CaffeineEntry[];
		sleepFoodData: SleepPoint[];
		sleepWithBedtime: { entryDate: string; bedtime: string }[];
		loading?: boolean;
	} = $props();

	const caffeineEntries = $derived(
		nutrientEntries.filter((e) => e.caffeine !== null && e.caffeine > 0)
	);

	const result = $derived.by(() => {
		if (caffeineEntries.length === 0 || sleepFoodData.length === 0) return null;
		return computeCaffeineSleepCutoff(
			caffeineEntries.map((e) => ({
				date: e.date,
				eatenAt: e.eatenAt,
				caffeine: e.caffeine ?? 0
			})),
			[
				...sleepFoodData,
				...sleepWithBedtime.map((night) => ({
					date: night.entryDate,
					sleepQuality: null,
					sleepDurationMinutes: null,
					bedtime: night.bedtime
				}))
			],
			deviceTimeZone()
		);
	});

	const confidence = $derived(result?.confidence ?? 'insufficient');
	const sampleSize = $derived(result?.sampleSize ?? 0);
	const hourlyImpact = $derived(result?.hourlyImpact ?? []);

	// A personal cutoff that held up in the test, else the time for the usual dose.
	const cutoffHour = $derived(result?.estimatedCutoffHour ?? null);
	const figureMinutes = $derived(
		cutoffHour !== null ? cutoffHour * 60 : (result?.usualCutoffMinutes ?? null)
	);
	const figureLabel = $derived(
		cutoffHour !== null
			? m.ledger_insights_caffeine_cutoff()
			: m.ledger_insights_caffeine_usual({ mg: result?.usualDoseMg ?? 0 })
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_caffeine_sleep()}
	headline={figureLabel}
	figure={figureMinutes !== null ? clockFromMinutes(figureMinutes) : undefined}
	{figureLabel}
	{confidence}
	{sampleSize}
	sampleUnit="nights"
>
	{#snippet children()}
		{#if result}
			<div class="flex flex-col">
				{#each result.doseCutoffs as dose, index (index)}
					<!-- Only the smallest and the largest dose were measured. -->
					<LedgerRow
						label={dose.maxMg === null
							? m.ledger_insights_caffeine_more()
							: m.ledger_insights_caffeine_up_to({ mg: dose.maxMg })}
						suffix={index > 0 && dose.maxMg !== null
							? m.ledger_insights_caffeine_estimate()
							: undefined}
						value={m.ledger_insights_caffeine_until({
							time: clockFromMinutes(dose.cutoffMinutes)
						})}
						density="dense"
					/>
				{/each}
			</div>
			<p class="type-body-dense text-ink-secondary">
				<NumText
					text={result.bedtimeAssumed
						? m.ledger_insights_caffeine_bedtime_assumed({
								time: clockFromMinutes(result.bedtimeMinutes)
							})
						: m.ledger_insights_caffeine_bedtime({
								time: clockFromMinutes(result.bedtimeMinutes),
								count: CAFFEINE_BEDTIME_NIGHTS
							})}
				/>
			</p>
			<p class="type-label text-ink-secondary">
				<NumText text={m.ledger_insights_caffeine_evidence()} />
			</p>
		{/if}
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
			{#if result && result.pValue !== null}
				<p class="type-label text-ink-secondary">
					{m.analytics_caffeine_tested({
						n: result.comparisons.toString(),
						p: formatNumber(result.pValue, 3)
					})}
				</p>
			{/if}
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
