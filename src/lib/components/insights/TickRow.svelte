<script lang="ts">
	import { cn } from '$lib/utils';
	import type { ScaleTick } from '$lib/components/ledger/ScaleBar.svelte';

	let { ticks, class: className }: { ticks: ScaleTick[]; class?: string } = $props();

	const clamp = (v: number) => Math.max(0, Math.min(1, v));
	// Ticks at the ends align to the edge; the rest are centred on their position (as ScaleBar).
	const tickStyle = (at: number) => {
		const pct = clamp(at) * 100;
		if (pct <= 2) return 'left: 0';
		if (pct >= 98) return 'right: 0';
		return `left: ${pct}%; transform: translateX(-50%)`;
	};
</script>

<!-- Mono 12 labels spread under a bar or chart. -->
<div class={cn('type-meta relative h-4 text-ink-secondary', className)} aria-hidden="true">
	{#each ticks as tick, i (i)}
		<span class="absolute top-0 whitespace-nowrap" style={tickStyle(tick.at)}>{tick.label}</span>
	{/each}
</div>
