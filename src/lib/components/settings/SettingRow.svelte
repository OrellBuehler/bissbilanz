<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { cn } from '$lib/utils';
	import MonoNumbers from './MonoNumbers.svelte';
	import type { Component, Snippet } from 'svelte';

	type Props = {
		label: string;
		/** A wrapping 13 secondary line under the label. */
		description?: string;
		/** Right-aligned current value; its digits are always mono, `mono` sets all of it in mono. */
		value?: string | number | null;
		mono?: boolean;
		/** Destructive actions are destructive-coloured text; accent marks an "add" row. */
		tone?: 'ink' | 'destructive' | 'accent';
		href?: string;
		target?: string;
		rel?: string;
		onclick?: (event: MouseEvent) => void;
		/** Only when the row navigates somewhere non-obvious. */
		chevron?: boolean;
		/** Trailing glyph of an action row (download, external link ...). */
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		busy?: boolean;
		disabled?: boolean;
		/** Renders the label as a <label> for a control in `control`. */
		labelFor?: string;
		/** A control outside the tappable area: a switch, an input, an icon button. */
		control?: Snippet;
		leading?: Snippet;
		/** Extra content under the row's text, inside the row. */
		children?: Snippet;
		divider?: boolean;
		ariaLabel?: string;
		id?: string;
		class?: string;
		testid?: string;
	};

	let {
		label,
		description,
		value,
		mono = false,
		tone = 'ink',
		href,
		target,
		rel,
		onclick,
		chevron = false,
		icon: Icon,
		busy = false,
		disabled = false,
		labelFor,
		control,
		leading,
		children,
		divider = true,
		ariaLabel,
		id,
		class: className,
		testid
	}: Props = $props();

	const labelTone = $derived(
		tone === 'destructive'
			? 'text-destructive'
			: tone === 'accent'
				? 'text-ledger-accent'
				: 'text-ink'
	);
	const interactive = 'transition-colors hover:bg-raised disabled:pointer-events-none';
</script>

{#snippet main()}
	{@render leading?.()}
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		{#if labelFor}
			<label for={labelFor} class={cn('type-body break-words', labelTone)}>{label}</label>
		{:else}
			<span class={cn('type-body break-words', labelTone, disabled && 'text-ink-tertiary')}
				>{label}</span
			>
		{/if}
		{#if description}
			<span class="type-label text-ink-secondary">{description}</span>
		{/if}
		{@render children?.()}
	</span>
	{#if value !== undefined && value !== null && value !== ''}
		<span
			class={cn(
				'max-w-[55%] shrink-0 text-right text-ink-secondary',
				mono ? 'type-row-value-large' : 'type-body-dense'
			)}
			>{#if mono}{value}{:else}<MonoNumbers text={String(value)} />{/if}</span
		>
	{/if}
	{#if busy}
		<LoaderCircle class="size-[18px] shrink-0 animate-spin text-ink-secondary" />
	{:else if Icon}
		<Icon
			class={cn('size-[18px] shrink-0', tone === 'ink' ? 'text-ink-secondary' : labelTone)}
			strokeWidth={2}
		/>
	{/if}
	{#if chevron}
		<ChevronRight class="size-4 shrink-0 text-ink-tertiary" />
	{/if}
{/snippet}

<div
	{id}
	data-testid={testid}
	class={cn(
		'flex min-h-12 min-w-0 items-center gap-3',
		divider && 'border-b border-hairline',
		className
	)}
>
	{#if href && !disabled}
		<a
			{href}
			{target}
			{rel}
			aria-label={ariaLabel}
			class={cn(
				'-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 py-3',
				interactive
			)}
		>
			{@render main()}
		</a>
	{:else if onclick}
		<button
			type="button"
			aria-label={ariaLabel}
			disabled={disabled || busy}
			aria-busy={busy || undefined}
			class={cn(
				'-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 py-3 text-left',
				interactive
			)}
			{onclick}
		>
			{@render main()}
		</button>
	{:else}
		<div class="flex min-w-0 flex-1 items-center gap-3 py-3">
			{@render main()}
		</div>
	{/if}
	{#if control}
		<div class="flex shrink-0 items-center">{@render control()}</div>
	{/if}
</div>
