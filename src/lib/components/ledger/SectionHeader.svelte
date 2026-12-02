<script lang="ts">
	import { cn } from '$lib/utils';
	import NumText from './NumText.svelte';
	import type { Snippet } from 'svelte';
	import { formatNumber } from '$lib/utils/number';

	export type SectionStatusTone = 'secondary' | 'positive' | 'warning' | 'destructive' | 'accent';

	type Props = {
		/** Rendered as an eyebrow (12/600, uppercase, +1.2 tracking). */
		title: string;
		/** A mono total on the right, e.g. a meal's calories (14/600). */
		total?: string | number;
		/** A short status on the right, e.g. "Optimal" in the positive colour. */
		status?: string;
		statusTone?: SectionStatusTone;
		/** Heading level for the document outline. */
		level?: 2 | 3 | 4;
		/** Extra trailing content (SectionAction, a menu ...), after total/status. */
		trailing?: Snippet;
		/** Wraps the title in a button, e.g. to collapse the section. */
		onTitleClick?: () => void;
		titleExpanded?: boolean;
		id?: string;
		class?: string;
	};

	let {
		title,
		total,
		status,
		statusTone = 'secondary',
		level = 2,
		trailing,
		onTitleClick,
		titleExpanded,
		id,
		class: className
	}: Props = $props();

	const toneClass: Record<SectionStatusTone, string> = {
		secondary: 'text-ink-secondary font-normal',
		positive: 'text-positive font-semibold',
		warning: 'text-warning font-semibold',
		destructive: 'text-destructive font-semibold',
		accent: 'text-ledger-accent font-semibold'
	};
</script>

<div
	data-section-header
	class={cn(
		'flex min-h-9 items-end justify-between gap-3 border-b-[1.5px] border-rule pb-2',
		className
	)}
>
	<svelte:element this={`h${level}`} {id} class="type-eyebrow min-w-0 text-ink">
		{#if onTitleClick}
			<button
				type="button"
				class="type-eyebrow -my-2 py-2 text-left text-ink"
				aria-expanded={titleExpanded}
				onclick={onTitleClick}>{title}</button
			>
		{:else}
			{title}
		{/if}
	</svelte:element>
	{#if total !== undefined || status || trailing}
		<!-- A 36px action (SectionAction) overlaps the 8px under the rule so the
		     header keeps its height; a bare total or status sits on the title's line. -->
		<div class={cn('flex shrink-0 items-center gap-2', trailing && '-my-2')}>
			{#if status}
				<span class={cn('text-xs leading-[1.35]', toneClass[statusTone])}
					><NumText text={status} /></span
				>
			{/if}
			{#if total !== undefined}
				<span class="num text-sm leading-[1.35] font-semibold text-ink"
					>{typeof total === 'number' ? formatNumber(total) : total}</span
				>
			{/if}
			{@render trailing?.()}
		</div>
	{/if}
</div>
