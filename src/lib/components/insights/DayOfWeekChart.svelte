<script lang="ts">
	import { BarChart } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import { MACRO_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		goalLine,
		weekdayName
	} from '$lib/components/charts/ledger-chart';
	import type { MacroKey, DayRow, Goals } from '$lib/utils/insights';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	let { rows, goals }: { rows: DayRow[]; goals: Goals | null } = $props();

	let metric: MacroKey = $state('calories');

	const macroLabels: Record<MacroKey, () => string> = {
		calories: () => m.macro_calories(),
		protein: () => m.macro_protein(),
		carbs: () => m.macro_carbs(),
		fat: () => m.macro_fat(),
		fiber: () => m.macro_fiber()
	};
	// Short labels as in the macro lines ("P 34 · C 0 · F 2"); the full name is spoken.
	const metricOptions = $derived(
		(['calories', 'protein', 'carbs', 'fat', 'fiber'] as const).map((key) => ({
			value: key,
			label: { calories: 'kcal', protein: 'P', carbs: 'C', fat: 'F', fiber: 'Fi' }[key],
			description: macroLabels[key]()
		}))
	);

	const goalMap = $derived<Record<MacroKey, number>>({
		calories: goals?.calorieGoal ?? 0,
		protein: goals?.proteinGoal ?? 0,
		carbs: goals?.carbGoal ?? 0,
		fat: goals?.fatGoal ?? 0,
		fiber: goals?.fiberGoal ?? 0
	});

	const chartData = $derived.by(() => {
		const buckets = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
		for (const d of rows) {
			if (d[metric] === 0) continue;
			const dow = new Date(d.date + 'T00:00:00Z').getUTCDay();
			const mondayBased = dow === 0 ? 6 : dow - 1;
			buckets[mondayBased].sum += d[metric];
			buckets[mondayBased].count++;
		}
		return buckets.map((b, i) => ({
			index: i,
			day: weekdayName(i, 'short'),
			value: b.count > 0 ? Math.round(b.sum / b.count) : 0
		}));
	});

	const unit = $derived(metric === 'calories' ? 'kcal' : 'g');
	const format = (v: number) =>
		metric === 'calories' ? `${formatKcal(v)} kcal` : `${formatGrams(v)} g`;
	const goal = $derived(goalMap[metric]);
	const peak = $derived(chartData.reduce((a, b) => (b.value > a.value ? b : a), chartData[0]));
	const hasData = $derived(peak.value > 0);
	const yMax = $derived(Math.max(peak.value, goal || 0) * 1.12 || 100);

	const config = $derived<ChartConfig>({
		value: { label: macroLabels[metric](), color: MACRO_COLORS[metric] }
	});
</script>

<SegmentedRange
	options={metricOptions}
	value={metric}
	onChange={(v) => (metric = v as MacroKey)}
	label={m.ledger_insights_dow_metric()}
	fill
/>

{#if hasData}
	<div class="flex flex-wrap items-baseline gap-x-2.5">
		<span class="type-figure text-ink"
			>{metric === 'calories' ? formatKcal(peak.value) : formatGrams(peak.value)}</span
		>
		<span class="type-body-dense text-ink"
			>{m.ledger_insights_dow_peak({ unit, day: weekdayName(peak.index) })}</span
		>
	</div>
	<div
		class="h-44"
		role="img"
		aria-label={m.ledger_insights_dow_chart({
			macro: macroLabels[metric](),
			values: chartData.map((d) => `${d.day} ${format(d.value)}`).join(', ')
		})}
	>
		<ChartContainer {config} class="aspect-auto h-full w-full">
			<BarChart
				data={chartData}
				x="day"
				series={[{ key: 'value', label: macroLabels[metric](), color: MACRO_COLORS[metric] }]}
				yDomain={[0, yMax]}
				annotations={goal ? [goalLine(goal)] : []}
				grid={LEDGER_GRID}
				rule={false}
				bandPadding={0.35}
				padding={{ left: 34, bottom: 22, top: 6 }}
				props={{
					bars: { radius: 2, strokeWidth: 0 },
					xAxis: { tickLabelProps: LEDGER_TICK_LABEL },
					yAxis: {
						ticks: 3,
						format: (v: number) =>
							v === 0
								? ''
								: metric === 'calories' && v >= 1000
									? `${(v / 1000).toFixed(1)}k`
									: String(Math.round(v)),
						tickLabelProps: LEDGER_TICK_LABEL
					},
					tooltip: { ...LEDGER_TOOLTIP, item: { ...LEDGER_TOOLTIP.item, format } }
				}}
			/>
		</ChartContainer>
	</div>
	{#if goal}
		<p class="type-label text-ink-secondary">
			{m.ledger_insights_goal_dashed_unit({
				value: metric === 'calories' ? formatKcal(goal) : formatGrams(goal),
				unit
			})}
		</p>
	{/if}
{:else}
	<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
{/if}
