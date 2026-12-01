<script lang="ts">
	import TickRow from './TickRow.svelte';
	import { cn } from '$lib/utils';

	type Props = {
		/** One value per hour, midnight first (24 values). */
		counts: number[];
		/** Spoken summary, e.g. "Meals by hour, most at 12 and 19". */
		label: string;
		/** Hours to set in ink; the rest are secondary. Defaults to every non-empty hour. */
		highlight?: (hour: number, count: number) => boolean;
		class?: string;
	};

	let { counts, label, highlight, class: className }: Props = $props();

	const max = $derived(Math.max(1, ...counts));
</script>

<!-- When in the day something happens: an ink bar per hour on a hairline baseline, hour ticks below. -->
<div class={cn('flex flex-col gap-1.5', className)} role="img" aria-label={label}>
	<div class="flex h-11 items-end gap-[3px] border-b border-hairline">
		{#each counts as count, hour (hour)}
			<div
				class={cn(
					'min-w-0 flex-1 rounded-t-[1px]',
					count === 0
						? 'h-px bg-transparent'
						: (highlight?.(hour, count) ?? true)
							? 'bg-ink'
							: 'bg-ink-tertiary'
				)}
				style:height={count === 0 ? undefined : `${Math.max(6, (count / max) * 100)}%`}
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
