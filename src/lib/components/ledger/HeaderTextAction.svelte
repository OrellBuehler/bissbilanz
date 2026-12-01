<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Props = HTMLButtonAttributes & {
		/** "Close"/"Cancel": set in the secondary colour. */
		dismiss?: boolean;
		href?: string;
		children: Snippet;
	};

	let { dismiss = false, href, class: className, children, ...rest }: Props = $props();

	const classes = $derived(
		cn(
			'type-action inline-flex h-11 shrink-0 items-center rounded-lg px-3 transition-colors hover:bg-raised disabled:pointer-events-none disabled:text-ink-tertiary',
			dismiss ? 'text-ink-secondary hover:text-ink' : 'text-ink',
			className
		)
	);
</script>

{#if href}
	<a {href} class={classes}>{@render children()}</a>
{:else}
	<button type="button" class={classes} {...rest}>{@render children()}</button>
{/if}
