<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		message?: string;
		/** Buttons (primary/outline) under the message. */
		actions?: Snippet;
		class?: string;
	};

	let { title, message, actions, class: className }: Props = $props();
</script>

<!-- Typographic, no illustration or tinted tile. -->
<div class={cn('flex flex-col items-start gap-2 py-8', className)}>
	<p class="type-body font-semibold text-ink">{title}</p>
	{#if message}
		<p class="type-label max-w-prose text-ink-secondary">{message}</p>
	{/if}
	{#if actions}
		<div class="mt-2 flex flex-wrap gap-2">{@render actions()}</div>
	{/if}
</div>
