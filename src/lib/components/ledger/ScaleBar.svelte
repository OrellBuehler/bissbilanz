<script lang="ts" module>
	export type ScaleTick = {
		/** Position on the track, 0..1. */
		at: number;
		label: string;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		/** Marker position, 0..1 (clamped); null hides the marker. */
		marker: number | null;
		/** Optional tinted "good" band, 0..1 on the track. */
		band?: [number, number] | null;
		/** Mono 12 labels under the track. */
		ticks?: ScaleTick[];
		/** Spoken description, e.g. "Omega 6 to 3 ratio 3.1 to 1, ideal below 4 to 1". */
		label: string;
		class?: string;
	};

	let { marker, band = null, ticks = [], label, class: className }: Props = $props();

	const clamp = (v: number) => Math.max(0, Math.min(1, v));
	const markerPct = $derived(marker === null ? null : clamp(marker) * 100);

	// Ticks at the ends align to the edge; the rest are centred on their position.
	const tickStyle = (at: number) => {
		const pct = clamp(at) * 100;
		if (pct <= 2) return 'left: 0';
		if (pct >= 98) return 'right: 0';
		return `left: ${pct}%; transform: translateX(-50%)`;
	};
</script>

<div class={cn('flex flex-col gap-2', className)} role="img" aria-label={label}>
	<div class="relative h-2.5 rounded-[2px] bg-hairline">
		{#if band}
			<div
				class="absolute inset-y-0 rounded-[2px] bg-positive-band"
				style:left="{clamp(band[0]) * 100}%"
				style:width="{(clamp(band[1]) - clamp(band[0])) * 100}%"
			></div>
		{/if}
		{#if markerPct !== null}
			<div
				class="absolute -top-1 h-[18px] w-[3px] bg-ink"
				style:left="calc({markerPct}% - 1.5px)"
			></div>
		{/if}
	</div>
	{#if ticks.length > 0}
		<div class="type-meta relative h-4 text-ink-secondary" aria-hidden="true">
			{#each ticks as tick, i (i)}
				<span class="absolute top-0 whitespace-nowrap" style={tickStyle(tick.at)}>{tick.label}</span
				>
			{/each}
		</div>
	{/if}
</div>
