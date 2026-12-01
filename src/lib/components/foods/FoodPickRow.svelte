<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import AddButton from '$lib/components/ledger/AddButton.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { cn } from '$lib/utils';
	import { formatKcal } from '$lib/utils/number';
	import type { Snippet } from 'svelte';

	type Props = {
		name: string;
		/** Set in Geist at the start of the second line. */
		brand?: string | null;
		/** Per-serving macros, set in mono after the brand ("P 34 · C 0 · F 2"). */
		macros?: { protein?: number | null; carbs?: number | null; fat?: number | null } | null;
		/** Replaces the second line, e.g. "Last logged 14 Mar · 3 times". */
		detail?: Snippet;
		/** Calories per serving, right-aligned in mono. */
		calories?: number | null;
		/** The row opens this page ... */
		href?: string;
		/** ... or runs this (selection mode, a picker). */
		onclick?: () => void;
		/** Selection mode: the row toggles and shows a check box. */
		selected?: boolean;
		/** The accent "+" after the calories. */
		onAdd?: () => void;
		addLabel?: string;
		busy?: boolean;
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
		detail,
		calories,
		href,
		onclick,
		selected,
		onAdd,
		addLabel,
		busy = false,
		trailing,
		ariaLabel,
		class: className
	}: Props = $props();

	const meta = $derived(macros ? macroLine(macros) : '');
	const selecting = $derived(selected !== undefined);
	// Selection mode hides the trailing controls; the row then reaches the edge.
	const hasTrailing = $derived(!selecting && (!!onAdd || !!trailing));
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
				'flex size-5 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] border-ink',
				selected ? 'bg-ink text-on-ink' : 'bg-ground'
			)}
		>
			{#if selected}<Check class="size-3.5" strokeWidth={3} />{/if}
		</span>
	{/if}
	<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
		<span class="type-body truncate text-ink">{name}</span>
		{#if detail}
			<span class="type-label truncate text-ink-secondary">{@render detail()}</span>
		{:else if brand || meta}
			<span class="truncate text-ink-secondary">
				{#if brand}<span class="type-label">{brand}</span>{/if}{#if meta}<span class="type-meta"
						>{brand ? ' · ' : ''}{meta}</span
					>{/if}
			</span>
		{/if}
	</span>
	{#if calories !== undefined && calories !== null}
		<span class="type-row-value-large shrink-0 text-ink">{formatKcal(calories)}</span>
	{/if}
{/snippet}

<!-- The two-line picker row of Log food: name; brand and macros; kcal; accent "+". -->
<div class={cn('flex min-h-15 min-w-0 items-center gap-1 border-b border-hairline', className)}>
	{#if href && !selecting}
		<a {href} class={mainClass} aria-label={ariaLabel}>{@render main()}</a>
	{:else if onclick}
		<button
			type="button"
			class={mainClass}
			aria-label={ariaLabel}
			aria-pressed={selecting ? selected : undefined}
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
