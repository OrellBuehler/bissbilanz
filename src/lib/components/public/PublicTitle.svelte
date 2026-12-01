<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** The line above the title (a section or context). */
		eyebrow?: string;
		/** A calm line under the title. */
		lead?: string;
		/** Extra content under the lead (a date, a back link ...). */
		children?: Snippet;
		class?: string;
	};

	let { title, eyebrow, lead, children, class: className }: Props = $props();
</script>

<!-- A large, calm page title for the public pages. -->
<header class={cn('flex max-w-[42rem] flex-col gap-3', className)}>
	{#if eyebrow}
		<p class="type-eyebrow text-ink-secondary">{eyebrow}</p>
	{/if}
	<h1
		class="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance text-ink sm:text-[2.5rem]"
	>
		{title}
	</h1>
	{#if lead}
		<p class="text-[1.0625rem] leading-relaxed text-ink-secondary">{lead}</p>
	{/if}
	{@render children?.()}
</header>
