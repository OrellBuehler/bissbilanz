<script lang="ts" module>
	export type SplitSegment = {
		/** Share of the whole, any scale (normalised here). */
		share: number;
		/** A Tailwind background class (`bg-protein`) ... */
		fillClass?: string;
		/** ... or a CSS colour (`var(--ink)`). */
		color?: string;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		segments: SplitSegment[];
		/** Spoken description, e.g. "Calories by macro: protein 37 percent ...". */
		label: string;
		class?: string;
	};

	let { segments, label, class: className }: Props = $props();

	const visible = $derived(segments.filter((s) => Number.isFinite(s.share) && s.share > 0));
	const total = $derived(visible.reduce((sum, s) => sum + s.share, 0));
</script>

<div role="img" aria-label={label} class={cn('flex h-2.5 w-full gap-[3px]', className)}>
	{#if total > 0}
		{#each visible as segment, i (i)}
			<div
				class={cn('h-full min-w-[3px] rounded-[2px]', segment.fillClass)}
				style:width="{(segment.share / total) * 100}%"
				style:background-color={segment.color}
			></div>
		{/each}
	{:else}
		<div class="h-full w-full rounded-[2px] bg-hairline"></div>
	{/if}
</div>
