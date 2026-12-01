<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	export type LedgerRowTone =
		'secondary' | 'ink' | 'accent' | 'positive' | 'warning' | 'destructive';

	type Props = {
		label?: string;
		/** A 13 secondary suffix right after the label, e.g. "1.2×" or "50 g". */
		suffix?: string;
		/** Right-aligned value, set in mono. */
		value?: string | number;
		valueTone?: LedgerRowTone;
		/** 600 weight for totals. */
		strong?: boolean;
		/** A second line under the label in 13 secondary (brand, serving ...). */
		caption?: string;
		/** A second line under the label in mono 12 secondary ("P 34 · C 0 · F 2"). */
		meta?: string;
		/** 36 dense ledgers, 40 default, 60 two-line picker rows. */
		density?: 'dense' | 'default' | 'picker';
		/** Body size of the label: 15 in dense ledgers, 16 in lists and pickers. */
		labelSize?: 'dense' | 'body';
		href?: string;
		onclick?: (event: MouseEvent) => void;
		/** Show a chevron: only when the row navigates somewhere non-obvious. */
		chevron?: boolean;
		divider?: boolean;
		disabled?: boolean;
		leading?: Snippet;
		/** Replaces the label text (keeps the row layout). */
		labelContent?: Snippet;
		/** Replaces the value text, e.g. an input or a switch. */
		valueContent?: Snippet;
		/** Interactive content after the value, outside the tappable area (e.g. an add button). */
		trailing?: Snippet;
		id?: string;
		class?: string;
		ariaLabel?: string;
		ariaCurrent?: 'page' | 'true' | undefined;
	};

	let {
		label,
		suffix,
		value,
		valueTone = 'secondary',
		strong = false,
		caption,
		meta,
		density = 'default',
		labelSize,
		href,
		onclick,
		chevron = false,
		divider = true,
		disabled = false,
		leading,
		labelContent,
		valueContent,
		trailing,
		id,
		class: className,
		ariaLabel,
		ariaCurrent
	}: Props = $props();

	const toneClass: Record<LedgerRowTone, string> = {
		secondary: 'text-ink-secondary',
		ink: 'text-ink',
		accent: 'text-ledger-accent',
		positive: 'text-positive',
		warning: 'text-warning',
		destructive: 'text-destructive'
	};

	const heightClass = $derived(
		{ dense: 'min-h-9', default: 'min-h-10', picker: 'min-h-15' }[density]
	);
	const labelClass = $derived(
		(labelSize ?? (density === 'dense' || density === 'default' ? 'dense' : 'body')) === 'dense'
			? 'type-body-dense'
			: 'type-body'
	);
</script>

{#snippet main()}
	{@render leading?.()}
	<span class="flex min-w-0 flex-1 flex-col justify-center gap-[3px] py-2">
		{#if labelContent}
			{@render labelContent()}
		{:else}
			<span class={cn(labelClass, 'min-w-0 text-ink', strong && 'font-semibold')}>
				<span class="break-words">{label}</span>
				{#if suffix}
					<span class="type-label ml-0.5 text-ink-secondary">{suffix}</span>
				{/if}
			</span>
		{/if}
		{#if caption}
			<span class="type-label truncate text-ink-secondary">{caption}</span>
		{/if}
		{#if meta}
			<span class="type-meta truncate text-ink-secondary">{meta}</span>
		{/if}
	</span>
	{#if valueContent}
		<span class="flex shrink-0 items-center">{@render valueContent()}</span>
	{:else if value !== undefined && value !== null && value !== ''}
		<span
			class={cn(
				density === 'picker' ? 'type-row-value-large' : 'type-row-value',
				'shrink-0 text-right',
				strong ? 'font-semibold text-ink' : toneClass[valueTone]
			)}>{value}</span
		>
	{/if}
	{#if chevron}
		<ChevronRight class="size-4 shrink-0 text-ink-tertiary" />
	{/if}
{/snippet}

<div
	{id}
	class={cn(
		'flex min-w-0 items-center gap-3',
		heightClass,
		divider && 'border-b border-hairline',
		className
	)}
>
	{#if href && !disabled}
		<a
			{href}
			class="-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 transition-colors hover:bg-raised"
			aria-label={ariaLabel}
			aria-current={ariaCurrent}
		>
			{@render main()}
		</a>
	{:else if onclick}
		<button
			type="button"
			class="-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 text-left transition-colors hover:bg-raised disabled:pointer-events-none disabled:opacity-60"
			{disabled}
			aria-label={ariaLabel}
			{onclick}
		>
			{@render main()}
		</button>
	{:else}
		<div class="flex min-w-0 flex-1 items-center gap-3 self-stretch" aria-label={ariaLabel}>
			{@render main()}
		</div>
	{/if}
	{#if trailing}
		<div class="-mr-2.5 flex shrink-0 items-center">{@render trailing()}</div>
	{/if}
</div>
