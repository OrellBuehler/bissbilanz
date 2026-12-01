<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import InsightsSummary from '$lib/components/insights/InsightsSummary.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { computeWeightStats } from '$lib/analytics/weight-goal';
	import { formatKg } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import type { DexieWeightEntry } from '$lib/db/types';

	let {
		entries,
		size = 'display'
	}: {
		entries: DexieWeightEntry[];
		/** `display` (72) on the weight screen, `figure` (44) inside Insights. */
		size?: 'display' | 'figure';
	} = $props();

	const stats = $derived(computeWeightStats(entries));
	const kg = (value: number | null) => (value == null ? '—' : `${formatKg(value)} kg`);
	const delta = (value: number | null, suffix = 'kg') =>
		value == null ? '—' : `${signed(value, suffix === 'kg' ? 1 : 2)} ${suffix}`;
</script>

<!-- The latest weigh-in as the one headline figure, then trend and change as mono columns. -->
<div class="flex flex-col gap-5" data-weight-headline>
	<HeroNumber
		value={stats.latestKg == null ? '—' : formatKg(stats.latestKg)}
		unit="kg"
		{size}
		tone="ink"
	/>
	<InsightsSummary
		tiles={[
			{ label: m.weight_stat_avg7(), value: kg(stats.average7Kg) },
			{ label: m.weight_stat_change30(), value: delta(stats.change30Kg) },
			{
				label: m.weight_stat_rate(),
				value: delta(stats.ratePerWeekKg, m.analytics_kg_per_week())
			}
		]}
	/>
</div>
