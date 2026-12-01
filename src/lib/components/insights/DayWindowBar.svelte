<script lang="ts">
	import TickRow from './TickRow.svelte';
	import { cn } from '$lib/utils';

	type Props = {
		/** Start and end of the window in minutes after midnight; an end before the start wraps past midnight. */
		startMinutes: number;
		endMinutes: number;
		/** Spoken description, e.g. "Eating window 07:29 to 20:01". */
		label: string;
		class?: string;
	};

	let { startMinutes, endMinutes, label, class: className }: Props = $props();

	const DAY = 1440;
	const segments = $derived.by(() => {
		const start = Math.max(0, Math.min(DAY, startMinutes));
		const end = Math.max(0, Math.min(DAY, endMinutes));
		if (end >= start) return [[start, Math.max(end, start + 15)]];
		return [
			[start, DAY],
			[0, end]
		];
	});
</script>

<!-- A 24-hour track with the window drawn in ink, hour ticks below. -->
<div class={cn('flex flex-col gap-2', className)} role="img" aria-label={label}>
	<div class="relative h-2.5 rounded-[2px] bg-hairline">
		{#each segments as [from, to], i (i)}
			<div
				class="absolute inset-y-0 rounded-[2px] bg-ink"
				style:left="{(from / DAY) * 100}%"
				style:width="{((to - from) / DAY) * 100}%"
			></div>
		{/each}
	</div>
	<TickRow
		ticks={[0, 6, 12, 18, 24].map((h) => ({
			at: h / 24,
			label: String(h % 24).padStart(2, '0')
		}))}
	/>
</div>
