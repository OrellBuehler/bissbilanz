<script lang="ts">
	import type { ConfidenceLevel } from '$lib/analytics/correlation';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';
	import SectionHeader, {
		type SectionStatusTone
	} from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import Pin from '@lucide/svelte/icons/pin';
	import PinOff from '@lucide/svelte/icons/pin-off';
	import { getInsightPinContext } from '$lib/insights/context';

	const pinContext = getInsightPinContext();

	/** What `sampleSize` actually counts — cards mislabel this as "days" otherwise. */
	type SampleUnit = 'days' | 'nights' | 'weeks' | 'weigh-ins' | 'entries';

	let {
		title,
		headline,
		confidence,
		sampleSize,
		sampleUnit = 'days',
		insufficientReason,
		borderColor: _borderColor,
		loading = false,
		skeletonClass = 'h-24',
		status,
		statusTone = 'secondary',
		figure,
		figureLabel,
		figureAside,
		children
	}: {
		title: string;
		headline: string;
		confidence: ConfidenceLevel;
		sampleSize: number;
		/** Unit `sampleSize` is counted in. Defaults to 'days'. */
		sampleUnit?: SampleUnit;
		/**
		 * A pre-localized, metric-specific explanation of what's still missing
		 * (e.g. "2 more weigh-ins needed"). When omitted, falls back to a generic
		 * `7 - sampleSize` estimate in `sampleUnit` — and never claims "0 more"
		 * when that estimate isn't positive.
		 */
		insufficientReason?: string;
		/** Ignored in Ledger; kept for call sites. */
		borderColor?: string;
		loading?: boolean;
		skeletonClass?: string;
		/** Status on the section header ("Optimal"); defaults to the sample size. */
		status?: string;
		statusTone?: SectionStatusTone;
		/** The card's figure in mono 44 ("3.1:1"), shown instead of the headline text. */
		figure?: string;
		/** Text on the figure's baseline ("DII score"). */
		figureLabel?: string;
		/** Right-aligned mono lines beside the figure. */
		figureAside?: Snippet;
		children: Snippet;
	} = $props();

	const sampleBadge = $derived.by(() => {
		const count = sampleSize.toString();
		switch (sampleUnit) {
			case 'nights':
				return m.confidence_sample_nights({ count });
			case 'weeks':
				return m.confidence_sample_weeks({ count });
			case 'weigh-ins':
				return m.confidence_sample_weighins({ count });
			case 'entries':
				return m.confidence_sample_entries({ count });
			default:
				return m.confidence_sample_days({ count });
		}
	});

	// Never claims "0 more days": a card whose real threshold isn't the generic
	// 7-sample cutoff (TDEE needs both weigh-ins and calorie days, for example)
	// passes its own `insufficientReason` instead of relying on this estimate.
	const genericInsufficientMessage = $derived.by(() => {
		const needed = Math.max(0, 7 - sampleSize);
		if (needed <= 0) return m.confidence_data_needed_generic();
		const count = needed.toString();
		switch (sampleUnit) {
			case 'nights':
				return m.confidence_data_needed_nights({ count });
			case 'weeks':
				return m.confidence_data_needed_weeks({ count });
			case 'weigh-ins':
				return m.confidence_data_needed_weighins({ count });
			case 'entries':
				return m.confidence_data_needed_entries({ count });
			default:
				return m.confidence_data_needed_days({ count });
		}
	});

	const insufficientMessage = $derived(insufficientReason ?? genericInsufficientMessage);
</script>

{#snippet header(showStatus: boolean)}
	<SectionHeader
		{title}
		status={showStatus
			? (status ??
				(confidence === 'high' || confidence === 'medium' ? sampleBadge : m.confidence_low_badge()))
			: undefined}
		statusTone={status ? statusTone : 'secondary'}
		level={3}
	>
		{#snippet trailing()}
			{#if pinContext}
				{@const ctx = pinContext()}
				<SectionAction
					label={ctx.pinned ? m.insights_unpin_action() : m.insights_pin_action()}
					icon={ctx.pinned ? PinOff : Pin}
					tone="secondary"
					aria-pressed={ctx.pinned}
					onclick={() => ctx.toggle()}
				/>
			{/if}
		{/snippet}
	</SectionHeader>
{/snippet}

<!-- An insight is a Ledger section: title and status on an ink rule, the figure, then its rows. -->
<section class="flex min-w-0 flex-col gap-2.5" aria-label={title}>
	{#if loading}
		{@render header(false)}
		<div class="{skeletonClass} rounded-lg bg-raised motion-safe:animate-pulse"></div>
	{:else}
		{@render header(confidence !== 'insufficient')}
		{#if confidence === 'insufficient'}
			<p class="type-body-dense text-ink-secondary">{insufficientMessage}</p>
			<p class="type-label text-ink-secondary">{m.confidence_keep_logging()}</p>
		{:else}
			{#if figure}
				<div class="flex items-baseline justify-between gap-4">
					<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
						<span class="type-figure text-ink">{figure}</span>
						{#if figureLabel}<span class="type-body-dense text-ink">{figureLabel}</span>{/if}
					</div>
					{#if figureAside}
						<div class="type-label num shrink-0 text-right text-ink-secondary">
							{@render figureAside()}
						</div>
					{/if}
				</div>
			{:else}
				<p class="type-body-dense font-medium text-ink">{headline}</p>
			{/if}
			{@render children()}
			{#if confidence === 'low'}
				<p class="type-label text-warning">{m.confidence_low()}</p>
			{/if}
		{/if}
	{/if}
</section>
