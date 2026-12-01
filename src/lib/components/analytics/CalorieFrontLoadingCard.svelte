<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { computeCalorieFrontLoading } from '$lib/analytics/calorie-patterns';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		eatenAt: string | null;
		calories: number;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const result = $derived.by(() => {
		if (nutrientEntries.length === 0) return null;
		return computeCalorieFrontLoading(nutrientEntries, deviceTimeZone());
	});

	const before = $derived(Math.max(0, Math.min(100, Math.round(result?.avgMorningPct ?? 0))));
	const after = $derived(100 - before);
	const frontLoaded = $derived(before >= 50);

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate(
			'calorie-front-loading',
			result?.confidence ?? 'insufficient',
			result?.sampleSize ?? 0
		)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_front_loading()}
	headline={m.analytics_front_loading_headline({
		pct: Math.round(result?.avgMorningPct ?? 0).toString()
	})}
	figure={result ? `${before}%` : undefined}
	figureLabel={m.ledger_insights_front_label()}
	status={result
		? frontLoaded
			? m.ledger_insights_front_loaded()
			: m.ledger_insights_back_loaded()
		: undefined}
	statusTone={frontLoaded ? 'positive' : 'secondary'}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<MacroSplitBar
				label={m.ledger_insights_front_split({ before, after })}
				segments={[
					{ share: before, fillClass: 'bg-ink' },
					{ share: after, fillClass: 'bg-ink-tertiary' }
				]}
			/>
			<div class="type-label flex justify-between gap-4 text-ink-secondary">
				<span>{m.ledger_insights_front_before()} <span class="num text-ink">{before}%</span></span>
				<span>{m.ledger_insights_front_after()} <span class="num text-ink">{after}%</span></span>
			</div>
			<div class="flex flex-col">
				<LedgerRow
					label={m.ledger_insights_front_days()}
					value="{result.daysAbove50Pct}/{result.totalDays}"
					density="dense"
				/>
			</div>
		{/if}
	{/snippet}
</InsightCard>
