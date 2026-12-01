<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { computeNOVAScore } from '$lib/analytics/food-quality';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
		novaGroup: number | null;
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
		const raw = computeNOVAScore(nutrientEntries);
		const uniqueDays = new Set(
			nutrientEntries.filter((e) => e.novaGroup !== null).map((e) => e.date)
		).size;
		return { ...raw, sampleSize: uniqueDays };
	});

	// Processing levels in ink shades; ultra-processed is the one meaningful colour.
	const groupFill: Record<number, string> = {
		1: 'bg-ink',
		2: 'bg-ink-secondary',
		3: 'bg-ink-tertiary',
		4: 'bg-destructive'
	};

	const groupLabels = [
		m.analytics_nova_group1,
		m.analytics_nova_group2,
		m.analytics_nova_group3,
		m.analytics_nova_group4
	];

	const pct = (value: number) => Math.round(value);
	const unprocessed = $derived(
		result ? pct(result.byGroup.filter((g) => g.group <= 2).reduce((s, g) => s + g.pct, 0)) : 0
	);
	const processed = $derived(
		result ? pct(result.byGroup.filter((g) => g.group >= 3).reduce((s, g) => s + g.pct, 0)) : 0
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_nova()}
	headline={m.analytics_nova_headline({
		pct: Math.round(result?.ultraProcessedPct ?? 0).toString()
	})}
	figure={`${pct(result?.ultraProcessedPct ?? 0)}%`}
	figureLabel={m.ledger_nova_ultra()}
	status={result
		? m.ledger_nova_entries({
				entries: nutrientEntries.length,
				tagged: pct(result.coveragePct)
			})
		: undefined}
	confidence={result?.confidence ?? 'insufficient'}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<MacroSplitBar
				label={m.ledger_nova_split({ unprocessed, processed })}
				segments={result.byGroup.map((g) => ({ share: g.pct, fillClass: groupFill[g.group] }))}
			/>
			<div class="type-label flex justify-between gap-4 text-ink-secondary">
				<span>{m.ledger_nova_unprocessed()} <span class="num text-ink">{unprocessed}%</span></span>
				<span>{m.ledger_nova_processed()} <span class="num text-ink">{processed}%</span></span>
			</div>
			<div class="flex flex-col">
				{#each result.byGroup as group (group.group)}
					<LedgerRow
						label="NOVA {group.group} · {groupLabels[group.group - 1]()}"
						value="{pct(group.pct)}%"
						density="dense"
					/>
				{/each}
			</div>
			<p class="type-label text-ink-secondary">
				{m.analytics_nova_coverage({ pct: Math.round(result.coveragePct).toString() })} ·
				{m.analytics_nova_unknown({ pct: Math.round(result.unknownPct).toString() })}
			</p>
		{/if}
	{/snippet}
</InsightCard>
