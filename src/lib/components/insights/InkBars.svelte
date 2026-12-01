<script lang="ts" module>
	export type InkBar = {
		key: string;
		value: number;
		/** Hover text for the bar ("Mon 30 Nov: 12.5 h"). */
		title?: string;
		/** Set the bar in the secondary tone instead of ink. */
		muted?: boolean;
	};
</script>

<script lang="ts">
	import TickRow from './TickRow.svelte';
	import type { ScaleTick } from '$lib/components/ledger/ScaleBar.svelte';
	import { cn } from '$lib/utils';

	type Props = {
		bars: InkBar[];
		/** Spoken summary of the chart. */
		label: string;
		/** Top of the scale; defaults to the largest value. */
		max?: number;
		/** Height class of the plot, e.g. `h-10`. */
		heightClass?: string;
		/** Bar colour as a Tailwind background class. */
		fillClass?: string;
		ticks?: ScaleTick[];
		class?: string;
	};

	let {
		bars,
		label,
		max,
		heightClass = 'h-10',
		fillClass = 'bg-ink',
		ticks = [],
		class: className
	}: Props = $props();

	const top = $derived(max ?? Math.max(1, ...bars.map((b) => b.value)));
</script>

<!-- A small ink bar chart without axes: one bar per value on a hairline baseline. -->
<div class={cn('flex flex-col gap-1.5', className)} role="img" aria-label={label}>
	<div class={cn('flex items-end gap-[3px] border-b border-hairline', heightClass)}>
		{#each bars as bar (bar.key)}
			<div
				class={cn('min-w-0 flex-1 rounded-t-[1px]', bar.muted ? 'bg-ink-tertiary' : fillClass)}
				style:height="{Math.max(bar.value > 0 ? 4 : 0, (bar.value / top) * 100)}%"
				title={bar.title}
			></div>
		{/each}
	</div>
	{#if ticks.length > 0}
		<TickRow {ticks} />
	{/if}
</div>
