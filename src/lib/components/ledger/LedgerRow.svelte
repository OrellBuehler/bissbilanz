<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { cn } from '$lib/utils';
	import NumText from './NumText.svelte';
	import { formatNumber } from '$lib/utils/number';
	import type { Component, Snippet } from 'svelte';

	export type LedgerRowTone =
		'secondary' | 'ink' | 'accent' | 'positive' | 'warning' | 'destructive';

	type Props = {
		label?: string;
		/** A 13 secondary suffix right after the label, e.g. "1.2×" or "50 g". */
		suffix?: string;
		/** Right-aligned value, set in mono. */
		value?: string | number | null;
		valueTone?: LedgerRowTone;
		/** `text` sets the value in Geist with only its numbers in mono (a setting's current choice). */
		valueFont?: 'mono' | 'text';
		/** 600 weight for totals. */
		strong?: boolean;
		/** Label colour: destructive for a delete row, accent for an "add" row. */
		labelTone?: 'ink' | 'destructive' | 'accent';
		/** A second line under the label in 13 secondary (brand, serving, a description ...). */
		caption?: string;
		/** A second line under the label in mono 12 secondary ("P 34 · C 0 · F 2"). */
		meta?: string;
		/** Captions and meta wrap instead of being cut to one line. */
		wrap?: boolean;
		/** 36 dense ledgers, 40 default, 48 settings and forms, 60 two-line picker rows. */
		density?: 'dense' | 'default' | 'comfortable' | 'picker';
		/** Body size of the label: 15 in dense ledgers, 16 in lists and pickers. */
		labelSize?: 'dense' | 'body';
		href?: string;
		/** Tooltip of the link, e.g. the full text of a cut label. */
		title?: string;
		target?: string;
		rel?: string;
		onclick?: (event: MouseEvent) => void;
		/** Show a chevron: only when the row navigates somewhere non-obvious. */
		chevron?: boolean;
		/** A trailing glyph of an action row (download, external link ...). */
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		/** A spinner in place of the glyph while the row's action runs. */
		busy?: boolean;
		divider?: boolean;
		disabled?: boolean;
		/** Renders the label as a <label> for the control in `trailing`. */
		labelFor?: string;
		leading?: Snippet;
		/** Replaces the label text (keeps the row layout). */
		labelContent?: Snippet;
		/** Extra content under the label and caption, inside the row. */
		children?: Snippet;
		/** Replaces the value text, e.g. an input or a switch. */
		valueContent?: Snippet;
		/** Interactive content after the value, outside the tappable area (a switch, an add button). */
		trailing?: Snippet;
		/** `icon` (44px icon buttons, glyph on the edge) or `control` (switch, input, menu). */
		trailingKind?: 'icon' | 'control';
		id?: string;
		class?: string;
		ariaLabel?: string;
		ariaCurrent?: 'page' | 'true' | undefined;
		testid?: string;
	};

	let {
		label,
		suffix,
		value,
		valueTone = 'secondary',
		valueFont = 'mono',
		strong = false,
		labelTone = 'ink',
		caption,
		meta,
		wrap = false,
		density = 'default',
		labelSize,
		href,
		title,
		target,
		rel,
		onclick,
		chevron = false,
		icon: Icon,
		busy = false,
		divider = true,
		disabled = false,
		labelFor,
		leading,
		labelContent,
		children,
		valueContent,
		trailing,
		trailingKind = 'icon',
		id,
		class: className,
		ariaLabel,
		ariaCurrent,
		testid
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
		{ dense: 'min-h-9', default: 'min-h-10', comfortable: 'min-h-12', picker: 'min-h-15' }[density]
	);
	const padClass = $derived(density === 'comfortable' ? 'py-3' : 'py-2');
	const labelClass = $derived(
		(labelSize ?? (density === 'dense' || density === 'default' ? 'dense' : 'body')) === 'dense'
			? 'type-body-dense'
			: 'type-body'
	);
	const labelColor = $derived(
		disabled
			? 'text-ink-tertiary'
			: { ink: 'text-ink', destructive: 'text-destructive', accent: 'text-ledger-accent' }[
					labelTone
				]
	);
	const valueClass = $derived(
		valueFont === 'text'
			? 'type-body-dense max-w-[55%]'
			: density === 'picker' || density === 'comfortable'
				? 'type-row-value-large'
				: 'type-row-value'
	);
	const hasValue = $derived(value !== undefined && value !== null && value !== '');
	const valueText = $derived(typeof value === 'number' ? formatNumber(value) : (value ?? ''));
</script>

{#snippet main()}
	{@render leading?.()}
	<span class={cn('flex min-w-0 flex-1 flex-col justify-center gap-[3px]', padClass)}>
		{#if labelContent}
			{@render labelContent()}
		{:else}
			<svelte:element
				this={labelFor ? 'label' : 'span'}
				for={labelFor}
				class={cn(labelClass, 'min-w-0', labelColor, strong && 'font-semibold')}
			>
				<span class="break-words">{label}</span>
				{#if suffix}
					<span class="type-label ml-0.5 text-ink-secondary"><NumText text={suffix} /></span>
				{/if}
			</svelte:element>
		{/if}
		{#if caption}
			<span class={cn('type-label text-ink-secondary', wrap ? 'break-words' : 'truncate')}
				><NumText text={caption} /></span
			>
		{/if}
		{#if meta}
			<span class={cn('type-meta text-ink-secondary', wrap ? 'break-words' : 'truncate')}
				>{meta}</span
			>
		{/if}
		{@render children?.()}
	</span>
	{#if valueContent}
		<span class="flex shrink-0 items-center">{@render valueContent()}</span>
	{:else if hasValue}
		<span
			class={cn(
				valueClass,
				'shrink-0 text-right',
				strong ? 'font-semibold text-ink' : toneClass[valueTone]
			)}
			>{#if valueFont === 'text'}<NumText text={valueText} />{:else}{valueText}{/if}</span
		>
	{/if}
	{#if busy}
		<LoaderCircle class="size-[18px] shrink-0 animate-spin text-ink-secondary" />
	{:else if Icon}
		<Icon
			class={cn('size-[18px] shrink-0', labelTone === 'ink' ? 'text-ink-secondary' : labelColor)}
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
		'flex min-w-0 items-center gap-3',
		heightClass,
		divider && 'border-b border-hairline',
		className
	)}
>
	{#if href && !disabled}
		<a
			{href}
			{target}
			{rel}
			class="-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 transition-colors hover:bg-raised"
			{title}
			aria-label={ariaLabel}
			aria-current={ariaCurrent}
		>
			{@render main()}
		</a>
	{:else if onclick}
		<button
			type="button"
			class="-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 text-left transition-colors hover:bg-raised disabled:pointer-events-none disabled:opacity-60"
			disabled={disabled || busy}
			aria-busy={busy || undefined}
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
		<!-- A 44px icon button's glyph lines up with the row's edge; a switch or
		     an input ends at the edge itself. -->
		<div class={cn('flex shrink-0 items-center', trailingKind === 'icon' && '-mr-2.5')}>
			{@render trailing()}
		</div>
	{/if}
</div>
