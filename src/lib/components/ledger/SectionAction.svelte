<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Component, Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Props = Omit<HTMLButtonAttributes, 'children'> & {
		/** Accessible name; with an icon only the icon shows. */
		label: string;
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		href?: string;
		/** Text actions ("Show all") are accent links; icons default to accent too. */
		tone?: 'accent' | 'ink' | 'secondary';
		children?: Snippet;
	};

	let {
		label,
		icon: Icon,
		href,
		tone = 'accent',
		class: className,
		children,
		...rest
	}: Props = $props();

	const toneClass = $derived(
		tone === 'ink' ? 'text-ink' : tone === 'secondary' ? 'text-ink-secondary' : 'text-ledger-accent'
	);
	// A 36px glyph box inside the section header; the ::after extends the hit
	// area to 44px without making the header taller.
	const classes = $derived(
		cn(
			'relative inline-flex shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-raised after:absolute after:-inset-1 disabled:pointer-events-none disabled:text-ink-tertiary',
			Icon && !children ? 'size-9' : 'type-label h-9 px-2 font-medium',
			toneClass,
			className
		)
	);
</script>

{#snippet content()}
	{#if Icon}
		<Icon class="size-[22px]" strokeWidth={2.2} />
	{/if}
	{@render children?.()}
{/snippet}

{#if href}
	<a {href} class={classes} aria-label={children ? undefined : label} title={label}>
		{@render content()}
	</a>
{:else}
	<button
		type="button"
		class={classes}
		aria-label={children ? undefined : label}
		title={label}
		{...rest}
	>
		{@render content()}
	</button>
{/if}
