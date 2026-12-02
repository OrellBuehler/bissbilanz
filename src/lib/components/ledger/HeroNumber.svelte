<script lang="ts">
	import { cn } from '$lib/utils';
	import { formatNumber } from '$lib/utils/number';
	import LedgerBar from './LedgerBar.svelte';
	import type { Snippet } from 'svelte';

	type Props = {
		value: string | number;
		/** Unit or label on the baseline: 17/500 beside hero and display, 15 beside a figure. */
		unit?: string;
		/** hero 92 (the one headline number), display 72 (detail), figure 44 (sections). */
		size?: 'hero' | 'display' | 'figure';
		tone?: 'accent' | 'ink' | 'destructive';
		/** 0..1. Shows the 6-high bar under the number when set. */
		progress?: number | null;
		barClass?: string;
		progressLabel?: string;
		progressText?: string;
		/** Captions under the bar, e.g. "2001 eaten" / "2200 goal". */
		leftCaption?: string | Snippet;
		rightCaption?: string | Snippet;
		/** Extra content after the unit, on the same baseline. */
		aside?: Snippet;
		/** Right-aligned mono 13 secondary lines beside the number ("ω-3 2.4 g/day"). */
		trailing?: Snippet;
		class?: string;
	};

	let {
		value,
		unit,
		size = 'hero',
		tone = 'accent',
		progress = null,
		barClass,
		progressLabel,
		progressText,
		leftCaption,
		rightCaption,
		aside,
		trailing,
		class: className
	}: Props = $props();

	const sizeClass = $derived(
		{ hero: 'type-hero', display: 'type-display', figure: 'type-figure' }[size]
	);
	const toneClass = $derived(
		{ accent: 'text-ledger-accent', ink: 'text-ink', destructive: 'text-destructive' }[tone]
	);
	const unitClass = $derived(size === 'figure' ? 'type-body-dense' : 'type-unit');
	const defaultBar = $derived(tone === 'destructive' ? 'bg-destructive' : 'bg-ledger-accent');
</script>

{#snippet caption(c: string | Snippet | undefined)}
	{#if typeof c === 'string'}{c}{:else if c}{@render c()}{/if}
{/snippet}

<!-- The one number of a screen or section: mono figure, its unit on the baseline,
     optionally a progress bar with captions and secondary lines on the right. -->
<div class={cn('flex flex-col gap-3', className)}>
	<div class="flex items-baseline justify-between gap-4">
		<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
			<span class={cn(sizeClass, toneClass, 'whitespace-nowrap')}
				>{typeof value === 'number' ? formatNumber(value) : value}</span
			>
			{#if unit}
				<span class={cn(unitClass, 'text-ink')}>{unit}</span>
			{/if}
			{@render aside?.()}
		</div>
		{#if trailing}
			<div class="type-aside shrink-0 text-right text-ink-secondary">
				{@render trailing()}
			</div>
		{/if}
	</div>
	{#if progress !== null && progress !== undefined}
		<LedgerBar
			value={progress}
			height={6}
			fillClass={barClass ?? defaultBar}
			label={progressLabel}
			valueText={progressText}
		/>
	{/if}
	{#if leftCaption || rightCaption}
		<div class="type-label flex justify-between gap-4 text-ink-secondary">
			<span class="min-w-0">{@render caption(leftCaption)}</span>
			<span class="min-w-0 text-right">{@render caption(rightCaption)}</span>
		</div>
	{/if}
</div>
