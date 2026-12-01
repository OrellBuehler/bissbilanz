<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Component, Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Props = Omit<HTMLButtonAttributes, 'children'> & {
		/** Accessible name; the button shows only the icon. */
		label: string;
		icon?: Component<{ class?: string; strokeWidth?: number; fill?: string }>;
		href?: string;
		/** Draws the icon filled (e.g. a favourite star that is on). */
		filled?: boolean;
		tone?: 'ink' | 'secondary' | 'accent';
		children?: Snippet;
	};

	let {
		label,
		icon: Icon,
		href,
		filled = false,
		tone = 'ink',
		class: className,
		children,
		disabled,
		...rest
	}: Props = $props();

	const toneClass = $derived(
		tone === 'accent'
			? 'text-ledger-accent'
			: tone === 'secondary'
				? 'text-ink-secondary'
				: 'text-ink'
	);
	const classes = $derived(
		cn(
			'inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-raised disabled:pointer-events-none disabled:text-ink-tertiary aria-disabled:pointer-events-none aria-disabled:text-ink-tertiary',
			toneClass,
			className
		)
	);
</script>

{#snippet content()}
	{#if Icon}
		<Icon
			class="size-[22px]"
			strokeWidth={filled ? 1.6 : 2}
			fill={filled ? 'currentColor' : 'none'}
		/>
	{/if}
	{@render children?.()}
{/snippet}

{#if href}
	<a
		{href}
		class={classes}
		aria-label={label}
		title={label}
		aria-disabled={disabled || undefined}
		tabindex={disabled ? -1 : undefined}
	>
		{@render content()}
	</a>
{:else}
	<button type="button" class={classes} aria-label={label} title={label} {disabled} {...rest}>
		{@render content()}
	</button>
{/if}
