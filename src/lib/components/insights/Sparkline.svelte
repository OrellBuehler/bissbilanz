<script lang="ts" generics="T extends Record<string, unknown>">
	import { LineChart } from 'layerchart';
	import { ChartContainer, type ChartConfig } from '$lib/components/ui/chart/index.js';
	import { LEDGER_TOOLTIP } from '$lib/components/charts/ledger-chart';
	import { cn } from '$lib/utils';

	type Props = {
		data: T[];
		/** Band key for the x axis (a unique label per point). */
		x: keyof T & string;
		y: keyof T & string;
		/** Series name in the tooltip. */
		name: string;
		/** CSS colour of the line (`MACRO_COLORS.protein`, `CHART_COLORS.ink`). */
		color: string;
		/** Spoken summary of the line. */
		label: string;
		format?: (value: number) => string;
		class?: string;
	};

	let { data, x, y, name, color, label, format, class: className }: Props = $props();

	const config = $derived<ChartConfig>({ [y]: { label: name, color } });
	const values = $derived(
		data
			.map((d) => d[y] as unknown)
			.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
	);
	const yDomain = $derived.by(() => {
		if (values.length === 0) return [0, 1];
		const min = Math.min(...values);
		const max = Math.max(...values);
		const pad = (max - min) * 0.12 || Math.max(1, max * 0.1);
		return [Math.max(0, min - pad), max + pad];
	});
</script>

<!-- A thin line without axes, for a ledger row; values show on hover as an ink chip. -->
<div class={cn('h-10 w-full', className)} role="img" aria-label={label}>
	<ChartContainer {config} class="aspect-auto h-full w-full">
		<LineChart
			{data}
			{x}
			{yDomain}
			series={[{ key: y, label: name, color }]}
			axis={false}
			grid={false}
			rule={false}
			padding={{ top: 4, bottom: 4, left: 2, right: 4 }}
			props={{
				spline: { strokeWidth: 1.75 },
				tooltip: {
					...LEDGER_TOOLTIP,
					item: {
						...LEDGER_TOOLTIP.item,
						format: (v: number) => (format ? format(v) : String(Math.round(v)))
					}
				}
			}}
		/>
	</ChartContainer>
</div>
