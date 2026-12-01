<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		/** The figure in mono 44 ("12", "80.4", "7:32"). */
		value: string | number;
		/** Text on the figure's baseline ("days", "kg"). */
		label?: string;
		tone?: 'ink' | 'accent' | 'destructive';
		/** Right-aligned secondary lines beside the figure. */
		aside?: Snippet;
		class?: string;
	};

	let { value, label, tone = 'ink', aside, class: className }: Props = $props();

	const toneClass = $derived(
		{ ink: 'text-ink', accent: 'text-ledger-accent', destructive: 'text-destructive' }[tone]
	);
</script>

<!-- A section's one number, as Insights sets it: mono 44 with its label on the baseline. -->
<div class={cn('flex items-baseline justify-between gap-4', className)}>
	<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
		<span class={cn('type-figure whitespace-nowrap', toneClass)}>{value}</span>
		{#if label}<span class="type-body-dense text-ink">{label}</span>{/if}
	</div>
	{#if aside}
		<div class="type-label shrink-0 text-right text-ink-secondary">
			{@render aside()}
		</div>
	{/if}
</div>
