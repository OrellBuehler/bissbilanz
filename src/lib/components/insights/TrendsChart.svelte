<script lang="ts">
	import { LineChart } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import Sparkline from './Sparkline.svelte';
	import { MACRO_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		goalLine,
		shortDateTick,
		sparseTicks
	} from '$lib/components/charts/ledger-chart';
	import { filterDaysWithEntries, type DayRow, type Goals } from '$lib/utils/insights';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	let { rows, goals }: { rows: DayRow[]; goals: Goals | null } = $props();

	type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';
	const MACROS: { key: MacroKey; label: () => string; goal: keyof Goals }[] = [
		{ key: 'protein', label: () => m.macro_protein(), goal: 'proteinGoal' },
		{ key: 'carbs', label: () => m.macro_carbs(), goal: 'carbGoal' },
		{ key: 'fat', label: () => m.macro_fat(), goal: 'fatGoal' },
		{ key: 'fiber', label: () => m.macro_fiber(), goal: 'fiberGoal' }
	];

	const withWeekday = $derived(rows.length <= 10);
	// Days without entries leave a gap in the lines instead of a dive to zero.
	const chartData = $derived(
		rows.map((d) => {
			const logged = d.calories > 0;
			return {
				label: shortDateTick(d.date, withWeekday),
				calories: logged ? d.calories : null,
				protein: logged ? d.protein : null,
				carbs: logged ? d.carbs : null,
				fat: logged ? d.fat : null,
				fiber: logged ? d.fiber : null
			};
		})
	);
	const active = $derived(filterDaysWithEntries(rows));
	const avg = (key: keyof DayRow) =>
		active.length > 0 ? active.reduce((s, d) => s + Number(d[key] ?? 0), 0) / active.length : null;
	const avgCalories = $derived(avg('calories'));
	const maxCalories = $derived(Math.max(0, ...rows.map((d) => d.calories)));
	const calorieGoal = $derived(goals?.calorieGoal ?? 0);
	const yMax = $derived(Math.max(maxCalories, calorieGoal) * 1.08 || 100);

	const config = $derived<ChartConfig>({
		calories: { label: m.macro_calories(), color: MACRO_COLORS.calories }
	});
	const ticks = $derived(
		sparseTicks(
			chartData.map((d) => d.label),
			4
		)
	);
	const kTick = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
</script>

{#if active.length === 0}
	<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
{:else}
	<div class="flex flex-wrap items-baseline gap-x-2.5">
		<span class="type-figure text-ink">{formatKcal(avgCalories ?? 0)}</span>
		<span class="type-body-dense text-ink">{m.ledger_insights_kcal_avg_daily()}</span>
	</div>
	<div
		class="h-44 sm:h-52"
		role="img"
		aria-label={m.ledger_insights_trend_chart({
			avg: formatKcal(avgCalories ?? 0),
			max: formatKcal(maxCalories)
		})}
	>
		<ChartContainer {config} class="aspect-auto h-full w-full">
			<LineChart
				data={chartData}
				x="label"
				series={[{ key: 'calories', label: m.macro_calories(), color: MACRO_COLORS.calories }]}
				yDomain={[0, yMax]}
				annotations={calorieGoal ? [goalLine(calorieGoal)] : []}
				grid={LEDGER_GRID}
				rule={false}
				padding={{ left: 34, bottom: 22, top: 6, right: 6 }}
				props={{
					spline: { strokeWidth: 2 },
					xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
					yAxis: {
						ticks: 3,
						format: (v: number) => (v === 0 ? '' : kTick(v)),
						tickLabelProps: LEDGER_TICK_LABEL
					},
					tooltip: {
						...LEDGER_TOOLTIP,
						item: { ...LEDGER_TOOLTIP.item, format: (v: number) => `${formatKcal(v)} kcal` }
					}
				}}
			/>
		</ChartContainer>
	</div>
	{#if calorieGoal}
		<p class="type-label text-ink-secondary">
			{m.ledger_insights_goal_dashed_unit({ value: formatKcal(calorieGoal), unit: 'kcal' })}
		</p>
	{/if}

	<p class="type-eyebrow mt-3 text-ink-secondary">{m.ledger_insights_macro_trends()}</p>
	<div class="flex flex-col">
		{#each MACROS as macro (macro.key)}
			{@const average = avg(macro.key) ?? 0}
			<div class="flex flex-col gap-1 border-b border-hairline py-2.5">
				<div class="flex items-baseline justify-between gap-3">
					<span class="type-body-dense min-w-0 text-ink"
						>{macro.label()}
						<span class="type-label text-ink-secondary">{m.ledger_insights_avg_daily()}</span></span
					>
					<span class="type-row-value shrink-0 text-ink-secondary"
						><span class="text-ink">{formatGrams(average)}</span>{#if goals?.[macro.goal]}
							/ {formatGrams(goals[macro.goal])}{/if} g</span
					>
				</div>
				<Sparkline
					data={chartData}
					x="label"
					y={macro.key}
					name={macro.label()}
					color={MACRO_COLORS[macro.key]}
					label={m.ledger_insights_macro_trend_label({
						macro: macro.label(),
						avg: formatGrams(average)
					})}
					format={(v) => `${formatGrams(v)} g`}
				/>
			</div>
		{/each}
	</div>
{/if}
