<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { computeOmegaRatio } from '$lib/analytics/food-quality';
	import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
	import { formatGrams } from '$lib/utils/number';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
		omega3: number | null;
		omega6: number | null;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const dailyAggregates = $derived.by(() =>
		aggregateEntriesByDay(nutrientEntries, ['omega3', 'omega6'] as const).map((day) => ({
			date: day.date,
			omega3: day.values.omega3 ?? 0,
			omega6: day.values.omega6 ?? 0,
			coverage: Math.min(day.coverage.omega3, day.coverage.omega6)
		}))
	);

	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeOmegaRatio(dailyAggregates);
	});

	const statusLabel = $derived.by(() => {
		const s = result?.status;
		if (s === 'optimal') return m.analytics_omega_optimal();
		if (s === 'elevated') return m.analytics_omega_elevated();
		if (s === 'high') return m.analytics_omega_high();
		return '';
	});

	const statusTone = $derived.by((): SectionStatusTone => {
		const s = result?.status;
		if (s === 'optimal') return 'positive';
		if (s === 'elevated') return 'warning';
		return 'destructive';
	});

	// Same scale as the mobile apps: 1:1 to 10:1, the good zone up to 4:1.
	const SCALE_MAX = 10;
	const IDEAL_LIMIT = 4;
	const ratioText = $derived(
		result?.ratio != null ? `${(Math.round(result.ratio * 10) / 10).toString()}:1` : ''
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_omega()}
	headline={result?.ratio != null
		? m.analytics_omega_headline({ ratio: (Math.round(result.ratio * 10) / 10).toString() })
		: m.analytics_omega_no_data()}
	figure={result?.ratio != null ? ratioText : undefined}
	status={result?.ratio != null ? statusLabel : undefined}
	{statusTone}
	confidence={result?.confidence ?? 'insufficient'}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet figureAside()}
		{#if result}
			<p>ω-3 {m.ledger_per_day({ value: formatGrams(result.avgOmega3) })}</p>
			<p>ω-6 {m.ledger_per_day({ value: formatGrams(result.avgOmega6) })}</p>
		{/if}
	{/snippet}
	{#snippet children()}
		{#if result?.ratio != null}
			<ScaleBar
				marker={result.ratio / SCALE_MAX}
				band={[0, IDEAL_LIMIT / SCALE_MAX]}
				ticks={[
					{ at: 0, label: '1:1' },
					{ at: IDEAL_LIMIT / SCALE_MAX, label: m.ledger_omega_limit_tick() },
					{ at: 1, label: '10:1' }
				]}
				label={m.ledger_omega_scale({ value: ratioText })}
			/>
			<p class="type-label text-ink-secondary">{m.analytics_omega_target()}</p>
		{/if}
	{/snippet}
</InsightCard>
