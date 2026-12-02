<script lang="ts">
	import { LineChart } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import { MACRO_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		goalLine,
		shortDateTick,
		sparseTicks
	} from './ledger-chart';
	import { formatKcal, formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type DailyData = { date: string } & MacroTotals;

	let {
		data,
		calorieGoal
	}: {
		data: DailyData[];
		calorieGoal?: number;
	} = $props();

	const withWeekday = $derived(data.length <= 10);
	// Days without entries leave a gap instead of a dive to zero.
	const chartData = $derived(
		data.map((d) => ({
			dateLabel: shortDateTick(d.date, withWeekday),
			calories: d.calories > 0 ? d.calories : null
		}))
	);
	const ticks = $derived(
		sparseTicks(
			chartData.map((d) => d.dateLabel),
			4
		)
	);

	// The calorie line is the accent, the one meaningful colour; no area fill.
	const config: ChartConfig = {
		calories: { label: m.macro_calories(), color: MACRO_COLORS.calories }
	};

	const maxCalories = $derived(Math.max(...data.map((d) => d.calories), 0));
	const hasData = $derived(maxCalories > 0);

	const goalInRange = $derived(!!calorieGoal && maxCalories >= calorieGoal * 0.25);
	const yMax = $derived(
		goalInRange ? Math.max(maxCalories, calorieGoal!) * 1.1 : maxCalories * 1.2 || 100
	);
	const kTick = (v: number) =>
		v === 0 ? '' : v >= 1000 ? `${formatNumber(v / 1000, 1)}k` : Math.round(v).toString();
</script>

{#if hasData}
	<div
		class="h-full w-full"
		role="img"
		aria-label={m.ledger_insights_trend_chart({
			avg: formatKcal(
				data.filter((d) => d.calories > 0).reduce((s, d) => s + d.calories, 0) /
					Math.max(1, data.filter((d) => d.calories > 0).length)
			),
			max: formatKcal(maxCalories)
		})}
	>
		<ChartContainer {config} class="aspect-auto h-full w-full">
			<LineChart
				data={chartData}
				x="dateLabel"
				series={[{ key: 'calories', label: m.macro_calories(), color: MACRO_COLORS.calories }]}
				annotations={goalInRange && calorieGoal ? [goalLine(calorieGoal)] : []}
				yDomain={[0, yMax]}
				grid={LEDGER_GRID}
				rule={false}
				padding={{ left: 34, bottom: 22, top: 6, right: 6 }}
				props={{
					spline: { strokeWidth: 2 },
					xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
					yAxis: { ticks: 4, format: kTick, tickLabelProps: LEDGER_TICK_LABEL },
					tooltip: {
						...LEDGER_TOOLTIP,
						item: {
							...LEDGER_TOOLTIP.item,
							format: (v: number | null) => (v == null ? '—' : `${formatKcal(v)} kcal`)
						}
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
