<script lang="ts">
	import { LineChart, Points } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { CHART_COLORS } from '$lib/colors';
	import {
		LEDGER_GRID,
		LEDGER_TICK_LABEL,
		LEDGER_TOOLTIP,
		shortDateTick,
		sparseTicks
	} from '$lib/components/charts/ledger-chart';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { rangeLabel } from '$lib/utils/ledger-dates';
	import { today, daysAgo, shiftDate } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';
	import { formatKg, formatNumber } from '$lib/utils/number';

	type ChartPoint = {
		entry_date: string;
		weight_kg: number;
		moving_avg: number | null;
	};

	let {
		data,
		onRangeChange,
		showRange = true,
		initialRange = '30d'
	}: {
		data: ChartPoint[];
		/** Called with the new window when the chart's own range control changes. */
		onRangeChange?: (start: string, end: string) => void;
		/** Hide the 7d/30d/90d/All control when the screen already has a range. */
		showRange?: boolean;
		initialRange?: string;
	} = $props();

	const rangeOptions = $derived([
		{ value: '7d', label: m.weight_range_7d(), description: m.ledger_range_7() },
		{ value: '30d', label: m.weight_range_30d(), description: m.ledger_range_30() },
		{ value: '90d', label: m.weight_range_90d(), description: m.ledger_range_90() },
		{ value: 'all', label: m.weight_range_all() }
	]);
	// svelte-ignore state_referenced_locally
	let activeRange = $state(initialRange);

	const selectRange = (key: string) => {
		activeRange = key;
		const end = today();
		if (key === '7d') onRangeChange?.(daysAgo(7), end);
		else if (key === '30d') onRangeChange?.(daysAgo(30), end);
		else if (key === '90d') onRangeChange?.(daysAgo(90), end);
		else onRangeChange?.('2000-01-01', end);
	};

	type ProjectionRange = 0 | 14 | 30 | 60;
	let projectionDays: ProjectionRange = $state(0);
	const projectionOptions = $derived([
		{ value: '0', label: m.weight_projection_off() },
		{ value: '14', label: m.weight_projection_14d() },
		{ value: '30', label: m.weight_projection_30d() },
		{ value: '60', label: m.weight_projection_60d() }
	]);

	function linearRegression(points: { x: number; y: number }[]) {
		const n = points.length;
		const sumX = points.reduce((s, p) => s + p.x, 0);
		const sumY = points.reduce((s, p) => s + p.y, 0);
		const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
		const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0);
		const denom = n * sumX2 - sumX * sumX;
		if (denom === 0) return { slope: 0, intercept: sumY / n };
		const slope = (n * sumXY - sumX * sumY) / denom;
		const intercept = (sumY - slope * sumX) / n;
		return { slope, intercept };
	}

	const canProject = $derived(data.length >= 3);
	const firstDateMs = $derived(data.length > 0 ? new Date(data[0].entry_date).getTime() : 0);

	const regression = $derived.by(() => {
		if (!canProject || projectionDays === 0) return null;
		const points = data.map((d) => ({
			x: (new Date(d.entry_date).getTime() - firstDateMs) / 86400000,
			y: Number(d.weight_kg)
		}));
		return linearRegression(points);
	});

	const withWeekday = $derived(data.length + projectionDays <= 10);

	const chartData = $derived.by(() => {
		const actual = data.map((d) => {
			const dayIndex = (new Date(d.entry_date).getTime() - firstDateMs) / 86400000;
			return {
				weightKg: Number(d.weight_kg),
				movingAvg: d.moving_avg != null ? Number(d.moving_avg) : null,
				projection: regression
					? Number((regression.slope * dayIndex + regression.intercept).toFixed(1))
					: null,
				dateLabel: shortDateTick(d.entry_date, withWeekday)
			};
		});

		if (!regression || projectionDays === 0 || data.length === 0) return actual;

		const lastIso = data[data.length - 1].entry_date;
		const lastDayIndex = (new Date(lastIso).getTime() - firstDateMs) / 86400000;
		const future = [];
		for (let i = 1; i <= projectionDays; i++) {
			future.push({
				weightKg: null as number | null,
				movingAvg: null as number | null,
				projection: Number(
					(regression.slope * (lastDayIndex + i) + regression.intercept).toFixed(1)
				),
				dateLabel: shortDateTick(shiftDate(lastIso, i), withWeekday)
			});
		}
		return [...actual, ...future];
	});

	const ticks = $derived(
		sparseTicks(
			chartData.map((d) => d.dateLabel),
			4
		)
	);

	const allValues = $derived.by(() => {
		const vals: number[] = [];
		for (const d of chartData) {
			if (d.weightKg != null) vals.push(d.weightKg);
			if (d.projection != null) vals.push(d.projection);
		}
		return vals;
	});
	const minWeight = $derived(allValues.length > 0 ? Math.min(...allValues) : 0);
	const maxWeight = $derived(allValues.length > 0 ? Math.max(...allValues) : 0);
	const padding = $derived((maxWeight - minWeight) * 0.15 || 2);
	const yDomain = $derived([Math.floor(minWeight - padding), Math.ceil(maxWeight + padding)]);

	const hasData = $derived(data.length > 0);
	const firstPoint = $derived(data[0] ?? null);
	const latestPoint = $derived(data.at(-1) ?? null);
	const rangeDelta = $derived(
		firstPoint && latestPoint ? Number(latestPoint.weight_kg) - Number(firstPoint.weight_kg) : null
	);
	const projectedWeight = $derived(
		projectionDays === 0 ? null : (chartData.at(-1)?.projection ?? null)
	);

	const config: ChartConfig = $derived({
		weightKg: { label: m.weight_actual(), color: CHART_COLORS.tertiary },
		movingAvg: { label: m.weight_trend(), color: CHART_COLORS.ink },
		...(projectionDays > 0
			? { projection: { label: m.weight_projection(), color: CHART_COLORS.secondary } }
			: {})
	});

	// Daily values as secondary dots on a thin line, the trend as the ink line, the projection dashed.
	const series = $derived([
		{
			key: 'weightKg',
			label: m.weight_actual(),
			color: CHART_COLORS.tertiary,
			props: { strokeWidth: 1 }
		},
		{
			key: 'movingAvg',
			label: m.weight_trend(),
			color: CHART_COLORS.ink,
			props: { strokeWidth: 2.25 }
		},
		...(projectionDays > 0
			? [
					{
						key: 'projection',
						label: m.weight_projection(),
						color: CHART_COLORS.secondary,
						props: { strokeWidth: 1.5, 'stroke-dasharray': '5 4' }
					}
				]
			: [])
	]);
</script>

{#snippet dailyPoints()}
	<Points seriesKey="weightKg" r={2.5} class="fill-ink-secondary" stroke="none" />
{/snippet}

<div class="flex flex-col gap-3">
	{#if showRange}
		<SegmentedRange
			options={rangeOptions}
			value={activeRange}
			onChange={selectRange}
			label={m.weight_chart()}
			class="self-start"
		/>
	{/if}

	{#if hasData}
		<div
			class="h-60 sm:h-72"
			role="img"
			aria-label={m.ledger_insights_weight_chart_label({
				first: formatKg(Number(firstPoint?.weight_kg ?? 0)),
				last: formatKg(Number(latestPoint?.weight_kg ?? 0)),
				count: data.length
			})}
		>
			<ChartContainer {config} class="aspect-auto h-full w-full">
				<LineChart
					data={chartData}
					x="dateLabel"
					{series}
					{yDomain}
					points={dailyPoints}
					grid={LEDGER_GRID}
					rule={false}
					padding={{ left: 30, bottom: 22, top: 6, right: 6 }}
					props={{
						xAxis: { ticks, tickLabelProps: LEDGER_TICK_LABEL },
						yAxis: {
							ticks: 4,
							// The bottom tick would sit on the first date label.
							format: (v: number) =>
								v === yDomain[0] ? '' : formatNumber(v, Number.isInteger(v) ? 0 : 1),
							tickLabelProps: LEDGER_TICK_LABEL
						},
						tooltip: {
							...LEDGER_TOOLTIP,
							hideTotal: true,
							item: {
								...LEDGER_TOOLTIP.item,
								format: (v: number | null) => (v == null ? '—' : `${formatKg(v)} kg`)
							}
						}
					}}
				/>
			</ChartContainer>
		</div>

		<div class="type-label flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
			<span class="flex items-center gap-1.5"
				><span class="size-1.5 rounded-full bg-ink-secondary" aria-hidden="true"
				></span>{m.weight_actual()}</span
			>
			<span class="flex items-center gap-1.5"
				><span class="h-0.5 w-4 rounded-full bg-ink" aria-hidden="true"
				></span>{m.weight_trend()}</span
			>
			{#if projectionDays > 0}
				<span class="flex items-center gap-1.5"
					><span class="w-4 border-t-[1.5px] border-dashed border-ink-secondary" aria-hidden="true"
					></span>{m.weight_projection()}</span
				>
			{/if}
			{#if firstPoint && latestPoint && rangeDelta !== null}
				<span class="type-meta ml-auto">
					{rangeLabel(firstPoint.entry_date, latestPoint.entry_date)} · {signed(rangeDelta, 1)} kg
				</span>
			{/if}
		</div>

		{#if canProject}
			<div class="flex flex-col">
				<LedgerRow
					label={m.weight_projection()}
					density="default"
					divider={projectedWeight !== null}
				>
					{#snippet valueContent()}
						<SegmentedRange
							options={projectionOptions}
							value={String(projectionDays)}
							onChange={(v) => (projectionDays = Number(v) as ProjectionRange)}
							label={m.weight_projection()}
						/>
					{/snippet}
				</LedgerRow>
				{#if projectedWeight !== null}
					<LedgerRow
						label={m.weight_projected()}
						suffix={m.ledger_insights_in_days({ count: projectionDays })}
						value="{formatKg(projectedWeight)} kg"
						valueTone="ink"
						density="dense"
						divider={false}
					/>
				{/if}
			</div>
		{/if}
	{:else}
		<p class="type-body-dense py-6 text-ink-secondary">{m.weight_no_entries()}</p>
	{/if}
</div>
