<script lang="ts">
	import { BarChart, LineChart, Points } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import { CHART_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		shortDateTick,
		sparseTicks
	} from '$lib/components/charts/ledger-chart';
	import * as m from '$lib/paraglide/messages';
	import { today, daysAgo } from '$lib/utils/dates';
	import type { DexieSleepEntry } from '$lib/db/types';
	import { formatNumber } from '$lib/utils/number';

	let {
		entries,
		rangeDays
	}: {
		entries: DexieSleepEntry[];
		/** The screen's range; without it the chart has its own 7d/30d/90d/All control. */
		rangeDays?: number;
	} = $props();

	let ownRange = $state('30');
	const rangeOptions = $derived([
		{ value: '7', label: m.weight_range_7d(), description: m.ledger_range_7() },
		{ value: '30', label: m.weight_range_30d(), description: m.ledger_range_30() },
		{ value: '90', label: m.weight_range_90d(), description: m.ledger_range_90() },
		{ value: 'all', label: m.weight_range_all() }
	]);

	const rangeStart = $derived.by(() => {
		if (rangeDays) return daysAgo(rangeDays);
		return ownRange === 'all' ? '2000-01-01' : daysAgo(Number(ownRange));
	});
	const rangeEnd = today();

	const filtered = $derived(
		entries
			.filter((e) => e.entryDate >= rangeStart && e.entryDate <= rangeEnd)
			.sort((a, b) => a.entryDate.localeCompare(b.entryDate))
	);

	const withWeekday = $derived(filtered.length <= 10);
	const chartData = $derived(
		filtered.map((e) => ({
			dateLabel: shortDateTick(e.entryDate, withWeekday),
			durationHours: +(e.durationMinutes / 60).toFixed(2),
			quality: e.quality
		}))
	);
	const ticks = $derived(
		sparseTicks(
			chartData.map((d) => d.dateLabel),
			4
		)
	);

	const avgDuration = $derived(
		filtered.length > 0
			? filtered.reduce((s, e) => s + e.durationMinutes, 0) / filtered.length / 60
			: null
	);
	const avgQuality = $derived(
		filtered.length > 0 ? filtered.reduce((s, e) => s + e.quality, 0) / filtered.length : null
	);
	// The zero tick would sit on the first date label.
	const hideZero = (v: number) => (v === 0 ? '' : formatNumber(v));
	const maxHours = $derived(Math.max(8, ...chartData.map((d) => d.durationHours)));

	const config: ChartConfig = {
		durationHours: { label: m.sleep_duration(), color: CHART_COLORS.ink },
		quality: { label: m.sleep_quality(), color: CHART_COLORS.ink }
	};
</script>

{#snippet qualityPoints()}
	<Points seriesKey="quality" r={2.5} class="fill-ink" stroke="none" />
{/snippet}

<div class="flex flex-col gap-6">
	{#if !rangeDays}
		<SegmentedRange
			options={rangeOptions}
			value={ownRange}
			onChange={(v) => (ownRange = v)}
			label={m.sleep_trend()}
			class="self-start"
		/>
	{/if}

	{#if filtered.length > 0}
		<section class="flex flex-col gap-3" aria-labelledby="sleep-duration-trend">
			<SectionHeader
				id="sleep-duration-trend"
				title={m.ledger_insights_duration_trend()}
				total={avgDuration != null
					? m.ledger_insights_avg_value({ value: `${formatNumber(avgDuration, 1)} h` })
					: undefined}
				level={3}
			/>
			<div
				class="h-48"
				role="img"
				aria-label={m.ledger_insights_sleep_duration_chart({
					avg: avgDuration != null ? formatNumber(avgDuration, 1) : '—',
					count: filtered.length
				})}
			>
				<ChartContainer {config} class="aspect-auto h-full w-full">
					<BarChart
						data={chartData}
						x="dateLabel"
						y="durationHours"
						series={[{ key: 'durationHours', label: m.sleep_duration(), color: CHART_COLORS.ink }]}
						yDomain={[0, Math.ceil(maxHours)]}
						grid={LEDGER_GRID}
						rule={false}
						bandPadding={filtered.length > 40 ? 0.15 : 0.35}
						padding={{ left: 26, bottom: 22, top: 6 }}
						props={{
							bars: { radius: 1.5, strokeWidth: 0 },
							xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
							yAxis: { ticks: 3, format: hideZero, tickLabelProps: LEDGER_TICK_LABEL },
							tooltip: {
								...LEDGER_TOOLTIP,
								hideTotal: true,
								item: {
									...LEDGER_TOOLTIP.item,
									format: (v: number | null) => (v == null ? '—' : `${formatNumber(v, 1)} h`)
								}
							}
						}}
					/>
				</ChartContainer>
			</div>
		</section>

		<section class="flex flex-col gap-3" aria-labelledby="sleep-quality-trend">
			<SectionHeader
				id="sleep-quality-trend"
				title={m.ledger_insights_quality_trend()}
				total={avgQuality != null
					? m.ledger_insights_avg_value({ value: `${formatNumber(avgQuality, 1)}/10` })
					: undefined}
				level={3}
			/>
			<div
				class="h-40"
				role="img"
				aria-label={m.ledger_insights_sleep_quality_chart({
					avg: avgQuality != null ? formatNumber(avgQuality, 1) : '—',
					count: filtered.length
				})}
			>
				<ChartContainer {config} class="aspect-auto h-full w-full">
					<LineChart
						data={chartData}
						x="dateLabel"
						series={[{ key: 'quality', label: m.sleep_quality(), color: CHART_COLORS.ink }]}
						yDomain={[0, 10]}
						points={qualityPoints}
						grid={LEDGER_GRID}
						rule={false}
						padding={{ left: 26, bottom: 22, top: 6, right: 6 }}
						props={{
							spline: { strokeWidth: 1.75 },
							xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
							yAxis: { ticks: [0, 5, 10], format: hideZero, tickLabelProps: LEDGER_TICK_LABEL },
							tooltip: {
								...LEDGER_TOOLTIP,
								hideTotal: true,
								item: {
									...LEDGER_TOOLTIP.item,
									format: (v: number | null) => (v == null ? '—' : `${formatNumber(v)}/10`)
								}
							}
						}}
					/>
				</ChartContainer>
			</div>
		</section>
	{:else}
		<p class="type-body-dense py-6 text-ink-secondary">{m.sleep_no_entries()}</p>
	{/if}
</div>
