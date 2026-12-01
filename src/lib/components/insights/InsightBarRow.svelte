<script lang="ts">
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Tone = 'ink' | 'secondary' | 'positive' | 'warning' | 'destructive' | 'accent';

	type Props = {
		label: string;
		/** A 13 secondary suffix after the label ("at least 150 g", "of goal"). */
		suffix?: string;
		/** Right-aligned mono value ("18/31 days", "92%"). */
		value: string;
		valueTone?: Tone;
		/** 0..1; values above 1 fill the track. */
		progress: number;
		/** Bar colour as a Tailwind background class (`bg-protein`, `bg-ink`). */
		fillClass?: string;
		/** A line under the bar in mono 12 secondary ("10 below · 3 above"). */
		caption?: string;
		/** `meta` (mono 12) for numbers, `label` (Geist 13) for a caption that is mostly words. */
		captionStyle?: 'meta' | 'label';
		/** Set the label in the mono face, for a label that is a number or a time ("14:00"). */
		labelMono?: boolean;
		/** Spoken text for the bar, e.g. "18 of 31 days". */
		barText?: string;
		leading?: Snippet;
		onclick?: () => void;
		/** Accessible name of the row button when it is clickable. */
		ariaLabel?: string;
		chevron?: boolean;
		divider?: boolean;
		class?: string;
	};

	let {
		label,
		suffix,
		value,
		valueTone = 'ink',
		progress,
		fillClass = 'bg-ink',
		caption,
		captionStyle = 'meta',
		labelMono = false,
		barText,
		leading,
		onclick,
		ariaLabel,
		chevron = false,
		divider = true,
		class: className
	}: Props = $props();

	const toneClass: Record<Tone, string> = {
		ink: 'text-ink',
		secondary: 'text-ink-secondary',
		positive: 'text-positive',
		warning: 'text-warning',
		destructive: 'text-destructive',
		accent: 'text-ledger-accent'
	};
</script>

<!-- A ledger row with its own thin bar: label and mono value, the bar, an optional mono caption. -->
{#snippet body()}
	{@render leading?.()}
	<span class="flex min-w-0 flex-1 flex-col gap-1.5">
		<span class="flex min-w-0 items-baseline justify-between gap-3">
			<span class="type-body-dense min-w-0 text-ink">
				<span class={cn('break-words', labelMono && 'num')}>{label}</span>{#if suffix}<span
						class="type-label ml-1 text-ink-secondary"><NumText text={suffix.trim()} /></span
					>{/if}
			</span>
			<span class={cn('type-row-value shrink-0 text-right', toneClass[valueTone])}>{value}</span>
		</span>
		<LedgerBar
			value={progress}
			{fillClass}
			label={barText ? label : undefined}
			valueText={barText}
		/>
		{#if caption}
			<span class={cn(captionStyle === 'meta' ? 'type-meta' : 'type-label', 'text-ink-secondary')}
				><NumText text={caption} /></span
			>
		{/if}
	</span>
	{#if chevron}
		<ChevronRight class="size-4 shrink-0 text-ink-tertiary" />
	{/if}
{/snippet}

<div class={cn('flex min-w-0 flex-col', divider && 'border-b border-hairline', className)}>
	{#if onclick}
		<button
			type="button"
			class="-mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-raised"
			aria-label={ariaLabel}
			{onclick}
		>
			{@render body()}
		</button>
	{:else}
		<div class="flex min-w-0 items-center gap-3 py-2.5">
			{@render body()}
		</div>
	{/if}
</div>
