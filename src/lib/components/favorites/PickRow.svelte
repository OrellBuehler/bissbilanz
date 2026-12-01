<script lang="ts" module>
	export type PickMacros = {
		protein?: number | null;
		carbs?: number | null;
		fat?: number | null;
	};
</script>

<script lang="ts">
	import AddButton from '$lib/components/ledger/AddButton.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { formatGrams, formatKcal } from '$lib/utils/number';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	type Props = {
		name: string;
		/** Per serving; builds the mono "P 34 · C 0 · F 2" line under the name. */
		macros?: PickMacros | null;
		/** Shown before the macros on the second line, e.g. a brand. */
		prefix?: string | null;
		/** Replaces the second line entirely. */
		meta?: string;
		/** Calories per serving, right-aligned in mono; null hides the figure. */
		kcal?: number | null;
		/** The row opens this (a detail page) ... */
		href?: string;
		/** ... or runs this. */
		onclick?: () => void;
		/** The accent "+": logs one serving or opens the log sheet. */
		onAdd?: () => void;
		addLabel?: string;
		busy?: boolean;
		/** After the name, e.g. a favourite star. */
		badge?: Snippet;
		class?: string;
	};

	let {
		name,
		macros = null,
		prefix = null,
		meta,
		kcal = null,
		href,
		onclick,
		onAdd,
		addLabel,
		busy = false,
		badge,
		class: className
	}: Props = $props();

	const line = $derived(
		meta ?? [prefix, macros ? macroLine(macros) : null].filter(Boolean).join(' · ')
	);
	const spoken = $derived(
		meta || !macros
			? undefined
			: [
					prefix,
					`${m.macro_protein()} ${formatGrams(macros.protein ?? 0)} g`,
					`${m.macro_carbs()} ${formatGrams(macros.carbs ?? 0)} g`,
					`${m.macro_fat()} ${formatGrams(macros.fat ?? 0)} g`,
					kcal !== null && kcal !== undefined ? `${formatKcal(kcal)} ${m.ledger_kcal()}` : null
				]
					.filter(Boolean)
					.join(', ')
	);

	const mainClass =
		'-ml-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-2 pl-2 text-left transition-colors hover:bg-raised';
</script>

<!-- The two-line picker row of Log food: name over its macros, mono calories, accent "+". -->
{#snippet main()}
	<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
		<span class="flex min-w-0 items-center gap-1.5">
			<span class="type-body truncate text-ink">{name}</span>
			{@render badge?.()}
		</span>
		{#if line}
			<span class="type-meta truncate text-ink-secondary" aria-hidden={spoken ? 'true' : undefined}
				>{line}</span
			>
		{/if}
		{#if spoken}<span class="sr-only">{spoken}</span>{/if}
	</span>
	{#if kcal !== null && kcal !== undefined}
		<span class="type-row-value-large shrink-0 text-ink" aria-hidden={spoken ? 'true' : undefined}
			>{formatKcal(kcal)}</span
		>
	{/if}
{/snippet}

<div class={cn('flex min-h-15 min-w-0 items-center gap-3 border-b border-hairline', className)}>
	{#if href}
		<a {href} class={mainClass}>{@render main()}</a>
	{:else if onclick}
		<button type="button" class={mainClass} {onclick}>{@render main()}</button>
	{:else}
		<div class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2">{@render main()}</div>
	{/if}
	{#if onAdd}
		<AddButton class="-mr-2.5" label={addLabel ?? name} {busy} onclick={onAdd} />
	{/if}
</div>
