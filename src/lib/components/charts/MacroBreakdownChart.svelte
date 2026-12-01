<script lang="ts">
	import { BarChart } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import { MACRO_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		shortDateTick,
		sparseTicks
	} from './ledger-chart';
	import { formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type DailyData = { date: string } & MacroTotals;
	type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';
	type ChartRow = DailyData & { dateLabel: string };

	let {
		data,
		visibleKeys
	}: {
		data: DailyData[];
		visibleKeys?: MacroKey[];
	} = $props();

	const withWeekday = $derived(data.length <= 10);
	const config: ChartConfig = {
		protein: { label: m.macro_protein(), color: MACRO_COLORS.protein },
		carbs: { label: m.macro_carbs(), color: MACRO_COLORS.carbs },
		fat: { label: m.macro_fat(), color: MACRO_COLORS.fat },
		fiber: { label: m.macro_fiber(), color: MACRO_COLORS.fiber }
	};

	const allSeries = [
		{ key: 'protein', label: m.macro_protein(), color: MACRO_COLORS.protein },
		{ key: 'carbs', label: m.macro_carbs(), color: MACRO_COLORS.carbs },
		{ key: 'fat', label: m.macro_fat(), color: MACRO_COLORS.fat },
		{ key: 'fiber', label: m.macro_fiber(), color: MACRO_COLORS.fiber }
	] as const satisfies Array<{ key: MacroKey; label: string; color: string }>;

	const activeKeys = $derived<MacroKey[]>(visibleKeys ?? ['protein', 'carbs', 'fat', 'fiber']);
	const activeSeries = $derived(allSeries.filter((s) => activeKeys.includes(s.key)));
	// Each day is a stacked split bar in the macro colours.
	const series = $derived(
		activeSeries.map((s) => ({
			key: s.key,
			label: s.label,
			color: s.color
		}))
	);

	const chartData = $derived<ChartRow[]>(
		data.map((d) => ({ ...d, dateLabel: shortDateTick(d.date, withWeekday) }))
	);
	const ticks = $derived(
		sparseTicks(
			chartData.map((d) => d.dateLabel),
			4
		)
	);

	const maxMacro = $derived(
		Math.max(...data.map((d) => activeKeys.reduce((sum, key) => sum + d[key], 0)), 0)
	);
	const hasData = $derived(maxMacro > 0);
	const yDomain = $derived([0, Math.max(maxMacro * 1.1, 50)]);
</script>

{#if hasData}
	<div
		class="h-full w-full"
		role="img"
		aria-label={m.ledger_insights_macro_chart({
			macros: series.map((s) => s.label).join(', '),
			days: data.length
		})}
	>
		<ChartContainer {config} class="aspect-auto h-full w-full">
			<BarChart
				data={chartData}
				x="dateLabel"
				{series}
				{yDomain}
				seriesLayout="stack"
				grid={LEDGER_GRID}
				legend={false}
				rule={false}
				bandPadding={data.length > 40 ? 0.15 : 0.32}
				padding={{ left: 34, bottom: 22, top: 6 }}
				props={{
					bars: { radius: 1, strokeWidth: 0, stroke: 'none' },
					xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
					yAxis: {
						ticks: 4,
						format: (v: number) => (v === 0 ? '' : `${Math.round(v)} g`),
						tickLabelProps: LEDGER_TICK_LABEL
					},
					tooltip: {
						...LEDGER_TOOLTIP,
						item: { ...LEDGER_TOOLTIP.item, format: (v: number) => `${formatGrams(v)} g` }
					}
				}}
			/>
		</ChartContainer>
	</div>
{:else}
	<div class="type-body-dense flex h-full items-center text-ink-secondary">
		{m.charts_no_data()}
	</div>
{/if}
