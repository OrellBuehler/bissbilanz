<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** A calm line under the subheader, before the rows. */
		description?: string;
		/** Trailing action (an accent "+ Add" text action). */
		trailing?: Snippet;
		level?: 3 | 4;
		id?: string;
		class?: string;
	};

	let { title, description, trailing, level = 3, id, class: className }: Props = $props();
</script>

<!-- A sub-group inside a settings group: a secondary eyebrow on a hairline. -->
<div data-section-header class={cn('flex flex-col pt-5', className)}>
	<div class="flex min-h-9 items-end justify-between gap-3 border-b border-hairline pb-2">
		<svelte:element this={`h${level}`} {id} class="type-eyebrow min-w-0 text-ink-secondary">
			{title}
		</svelte:element>
		{#if trailing}
			<div class="-my-2 flex shrink-0 items-center">{@render trailing()}</div>
		{/if}
	</div>
	{#if description}
		<p class="type-label pt-2.5 pb-1 text-ink-secondary">{description}</p>
	{/if}
</div>
