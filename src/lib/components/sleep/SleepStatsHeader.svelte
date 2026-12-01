<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import InsightsSummary from '$lib/components/insights/InsightsSummary.svelte';
	import { computeSleepStats, formatClockMinutes } from '$lib/utils/sleep-stats';
	import * as m from '$lib/paraglide/messages';
	import type { DexieSleepEntry } from '$lib/db/types';

	let { entries }: { entries: DexieSleepEntry[] } = $props();

	const stats = $derived(computeSleepStats(entries));

	const formatDuration = (minutes: number) => {
		const hours = Math.floor(minutes / 60);
		const rest = Math.round(minutes % 60);
		if (rest === 0) return m.sleep_hours_exact({ hours: String(hours) });
		return m.sleep_hours({ hours: String(hours), minutes: String(rest) });
	};
	const formatQuality = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(1));

	const schedule = $derived(
		stats.averageBedtimeMinutes === null && stats.averageWakeTimeMinutes === null
			? '—'
			: `${stats.averageBedtimeMinutes === null ? '--:--' : formatClockMinutes(stats.averageBedtimeMinutes)} – ${stats.averageWakeTimeMinutes === null ? '--:--' : formatClockMinutes(stats.averageWakeTimeMinutes)}`
	);
</script>

<!-- Last night's hours as the one headline figure, then the averages as mono columns. -->
<div class="flex flex-col gap-5">
	<HeroNumber
		value={stats.lastNight ? (stats.lastNight.durationMinutes / 60).toFixed(1) : '—'}
		unit="h"
		size="display"
		tone="ink"
		leftCaption={stats.lastNight
			? m.sleep_stats_quality_value({ quality: formatQuality(stats.lastNight.quality) })
			: m.sleep_widget_no_data()}
	/>
	<InsightsSummary
		tiles={[
			{
				label: m.sleep_stats_avg_duration(),
				value:
					stats.averageDurationMinutes === null
						? '—'
						: formatDuration(stats.averageDurationMinutes),
				hint: stats.nights > 0 ? m.sleep_stats_nights({ count: String(stats.nights) }) : null
			},
			{
				label: m.sleep_stats_avg_quality(),
				value: stats.averageQuality === null ? '—' : `${stats.averageQuality.toFixed(1)}/10`
			},
			{
				label: m.sleep_stats_avg_schedule(),
				value: schedule,
				hint: m.sleep_stats_bedtime_wake()
			}
		]}
	/>
</div>
