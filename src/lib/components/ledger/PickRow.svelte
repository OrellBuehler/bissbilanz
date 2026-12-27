<script lang="ts" module>
	export type PickMacros = {
		protein?: number | null;
		carbs?: number | null;
		fat?: number | null;
	};
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import AddButton from './AddButton.svelte';
	import RatingMark from './RatingMark.svelte';
	import { macroLine } from './MacroLine.svelte';
	import { cn } from '$lib/utils';
	import { formatGrams, formatKcal } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	type Props = {
		name: string;
		/** Set in Geist at the start of the second line. */
		brand?: string | null;
		/** Per-serving macros, set in mono on the second line ("P 34 · C 0 · F 2"). */
		macros?: PickMacros | null;
		/** Replaces the second line with mono text ("Last logged 14 Mar · 3×"). */
		meta?: string | null;
		/** Replaces the second line with a snippet in 13 secondary. */
		detail?: Snippet;
		/** Calories per serving, right-aligned in mono. */
		calories?: number | null;
		/** The row opens this page ... */
		href?: string;
		/** ... or runs this (expand in place, toggle the selection, pick). */
		onclick?: () => void;
		/** Selection mode: the row toggles and shows a check box. */
		selected?: boolean;
		/** Set when the row expands in place (Log food). */
		expanded?: boolean;
		/** The accent "+" after the calories. */
		onAdd?: () => void;
		addLabel?: string;
		busy?: boolean;
		/** The user's stars (1 to 5), after the name; nothing while unrated. */
		rating?: number | null;
		/** After the name, e.g. the heart of a favourite. */
		badge?: Snippet;
		/** Extra trailing controls after the "+", e.g. a "…" menu. */
		trailing?: Snippet;
		/** Spoken name of the row's main action when the visible text is not enough. */
		ariaLabel?: string;
		class?: string;
	};

	let {
		name,
		brand,
		macros,
		meta,
		detail,
		calories,
		href,
		onclick,
		selected,
		expanded,
		onAdd,
		addLabel,
		busy = false,
		rating,
		badge,
		trailing,
		ariaLabel,
		class: className
	}: Props = $props();

	const macroText = $derived(macros ? macroLine(macros) : '');
	const selecting = $derived(selected !== undefined);
	// Selection mode hides the trailing controls; the row then reaches the edge.
	const hasTrailing = $derived(!selecting && (!!onAdd || !!trailing));
	const hasCalories = $derived(calories !== undefined && calories !== null);
	// The mono macro line reads as letters and digits; say it in words instead.
	const spoken = $derived(
		detail || meta || !macros
			? undefined
			: [
					brand,
					`${m.macro_protein()} ${formatGrams(macros.protein ?? 0)} g`,
					`${m.macro_carbs()} ${formatGrams(macros.carbs ?? 0)} g`,
					`${m.macro_fat()} ${formatGrams(macros.fat ?? 0)} g`,
					hasCalories ? `${formatKcal(calories ?? 0)} ${m.ledger_kcal()}` : null
				]
					.filter(Boolean)
					.join(', ')
	);
	const mainClass = $derived(
		cn(
			'-ml-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-2 pl-2 text-left transition-colors hover:bg-raised',
			!hasTrailing && '-mr-2 pr-2'
		)
	);
</script>

{#snippet main()}
	{#if selecting}
		<span
			aria-hidden="true"
			class={cn(
				'flex size-5 shrink-0 items-center justify-center rounded-[5px] border-[1.5px]',
				selected ? 'border-ink bg-ink text-on-ink' : 'border-ink-secondary bg-ground'
			)}
		>
			{#if selected}<Check class="size-3.5" strokeWidth={3} />{/if}
		</span>
	{/if}
	<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
		<span class="flex min-w-0 items-center gap-1.5">
			<span class="type-body truncate text-ink">{name}</span>
			{#if rating}<RatingMark {rating} />{/if}
			{@render badge?.()}
		</span>
		{#if detail}
			<span class="type-label truncate text-ink-secondary">{@render detail()}</span>
		{:else if meta}
			<span class="type-meta truncate text-ink-secondary">{meta}</span>
		{:else if brand || macroText}
			<span class="truncate text-ink-secondary" aria-hidden={spoken ? 'true' : undefined}>
				{#if brand && macroText}<span class="inline-flex max-w-full items-baseline"
						><span class="type-label min-w-0 truncate">{brand}</span><span
							class="type-meta shrink-0 whitespace-pre">{` · ${macroText}`}</span
						></span
					>{:else if brand}<span class="type-label">{brand}</span>{:else}<span class="type-meta"
						>{macroText}</span
					>{/if}
			</span>
		{/if}
		{#if spoken}<span class="sr-only">{spoken}</span>{/if}
	</span>
	{#if hasCalories}
		<span class="type-row-value-large shrink-0 text-ink" aria-hidden={spoken ? 'true' : undefined}
			>{formatKcal(calories ?? 0)}</span
		>
	{/if}
{/snippet}

<!-- The two-line picker row: name; brand and macros; mono kcal; the accent "+". -->
<div class={cn('flex min-h-15 min-w-0 items-center gap-1 border-b border-hairline', className)}>
	{#if href && !selecting}
		<a {href} class={mainClass} aria-label={ariaLabel}>{@render main()}</a>
	{:else if onclick}
		<button
			type="button"
			class={mainClass}
			aria-label={ariaLabel}
			aria-pressed={selecting ? selected : undefined}
			aria-expanded={expanded}
			{onclick}
		>
			{@render main()}
		</button>
	{:else}
		<div class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2">{@render main()}</div>
	{/if}
	{#if hasTrailing}
		<div class="-mr-2.5 flex shrink-0 items-center">
			{#if onAdd}
				<AddButton label={addLabel ?? name} {busy} onclick={onAdd} />
			{/if}
			{@render trailing?.()}
		</div>
	{/if}
</div>
